// Package plugin is the backend of our Grafana Assistant replacement: an
// OpenAI-compatible (OpenRouter) chat proxy with admin-controlled models and
// rules, plus the resource endpoints the @grafana/assistant SDK expects.
package plugin

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/grafana/grafana-plugin-sdk-go/backend"
	"github.com/grafana/grafana-plugin-sdk-go/backend/instancemgmt"
	"github.com/grafana/grafana-plugin-sdk-go/backend/log"
	"github.com/grafana/grafana-plugin-sdk-go/backend/resource/httpadapter"
)

var (
	_ backend.CallResourceHandler   = (*App)(nil)
	_ backend.CheckHealthHandler    = (*App)(nil)
	_ instancemgmt.InstanceDisposer = (*App)(nil)
)

// App is one plugin instance (per org).
type App struct {
	backend.CallResourceHandler
	settings Settings
	client   *http.Client
}

// NewApp creates an App from the instance settings.
func NewApp(_ context.Context, s backend.AppInstanceSettings) (instancemgmt.Instance, error) {
	settings, err := loadSettings(s)
	if err != nil {
		return nil, err
	}
	app := &App{settings: settings, client: &http.Client{Timeout: 10 * time.Minute}}
	mux := http.NewServeMux()
	app.routes(mux)
	app.CallResourceHandler = httpadapter.New(mux)
	return app, nil
}

// Dispose releases resources when settings change.
func (a *App) Dispose() {}

// CheckHealth reports whether a provider key is configured.
func (a *App) CheckHealth(_ context.Context, _ *backend.CheckHealthRequest) (*backend.CheckHealthResult, error) {
	if a.settings.apiKey == "" {
		return &backend.CheckHealthResult{Status: backend.HealthStatusError, Message: "No provider API key configured"}, nil
	}
	return &backend.CheckHealthResult{Status: backend.HealthStatusOk, Message: "OK"}, nil
}

func (a *App) routes(mux *http.ServeMux) {
	mux.HandleFunc("GET /config", a.handleConfig)
	mux.HandleFunc("POST /chat/completions", a.handleChat)
	// Endpoints the @grafana/assistant SDK calls.
	mux.HandleFunc("GET /api/v1/usage/limits/prompt", a.handleLimits)
	mux.HandleFunc("GET /api/v1/settings/terms", a.handleTerms)
	mux.HandleFunc("/api/events/chats/{chatId}", func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusNoContent) })
	// Grafana Cloud backend features this deployment doesn't have.
	for _, p := range []string{"/api/v2/investigations", "/api/v2/investigations/", "/api/v1/durable-agents", "/api/v1/durable-agents/", "/api/v1/grots", "/api/v1/grots/"} {
		mux.HandleFunc(p, notAvailable)
	}
}

func notAvailable(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusNotImplemented, map[string]any{
		"status":  "error",
		"message": "This Grafana Cloud Assistant feature isn't available in this deployment.",
	})
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

// isAdmin reports whether the calling user is an org admin.
func isAdmin(ctx context.Context) bool {
	u := backend.UserFromContext(ctx)
	return u != nil && u.Role == "Admin"
}

func (a *App) handleConfig(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{
		"configured":    a.settings.apiKey != "",
		"models":        a.settings.Models,
		"defaultModel":  a.settings.DefaultModel,
		"efforts":       Efforts,
		"defaultEffort": a.settings.DefaultEffort,
		"orgRules":      a.settings.OrgRules,
		"isAdmin":       isAdmin(r.Context()),
	})
}

func (a *App) handleLimits(w http.ResponseWriter, _ *http.Request) {
	// BYOK: no usage limit (limit 0 means unlimited to the SDK).
	writeJSON(w, http.StatusOK, map[string]any{
		"status": "success",
		"data":   map[string]any{"total": 0, "limit": 0, "month": time.Now().UTC().Format("2006-01")},
	})
}

func (a *App) handleTerms(w http.ResponseWriter, _ *http.Request) {
	// No Grafana Cloud terms apply to a bring-your-own-key deployment.
	writeJSON(w, http.StatusOK, map[string]any{
		"status": "success",
		"data": map[string]any{
			"acceptedTermsAndConditions": true,
			"acceptedVersion":            "1.0.0",
			"version":                    "1.0.0",
			"termsType":                  "byok",
		},
	})
}

// chatRequest is what the frontend sends.
type chatRequest struct {
	Model    string            `json:"model"`
	Effort   string            `json:"effort"`
	Messages []json.RawMessage `json:"messages"`
	Tools    json.RawMessage   `json:"tools,omitempty"`
	// MaxTokens caps the reply (optional).
	MaxTokens int `json:"max_tokens,omitempty"`
}

// upstreamRequest builds the provider request: allowed model, reasoning
// effort, org rules added to the system prompt, streaming with usage.
func (a *App) upstreamRequest(req chatRequest) (map[string]any, error) {
	model := a.settings.model(req.Model)
	if req.Model == "" {
		model = a.settings.model(a.settings.DefaultModel)
	}
	if model == nil {
		return nil, fmt.Errorf("model %q is not allowed", req.Model)
	}
	if len(req.Messages) == 0 {
		return nil, fmt.Errorf("no messages")
	}
	messages := make([]any, 0, len(req.Messages)+1)
	if rules := strings.TrimSpace(a.settings.OrgRules); rules != "" {
		messages = append(messages, map[string]string{
			"role":    "system",
			"content": "Organization rules set by the Grafana admin. Always follow them:\n" + rules,
		})
	}
	for _, m := range req.Messages {
		messages = append(messages, m)
	}
	body := map[string]any{
		"model":    model.ID,
		"messages": messages,
		"stream":   true,
		"usage":    map[string]bool{"include": true},
	}
	if len(req.Tools) > 0 && string(req.Tools) != "null" && string(req.Tools) != "[]" {
		body["tools"] = req.Tools
	}
	if req.MaxTokens > 0 {
		body["max_tokens"] = req.MaxTokens
	}
	if model.Reasoning {
		effort := req.Effort
		if !validEffort(effort) {
			effort = a.settings.DefaultEffort
		}
		if effort == "none" {
			body["reasoning"] = map[string]any{"effort": "none", "exclude": true}
		} else {
			body["reasoning"] = map[string]any{"effort": effort}
		}
	}
	return body, nil
}

func (a *App) handleChat(w http.ResponseWriter, r *http.Request) {
	if a.settings.apiKey == "" {
		writeJSON(w, http.StatusServiceUnavailable, map[string]string{"error": "No provider API key configured. Ask an admin to set it on the plugin's configuration page."})
		return
	}
	var req chatRequest
	if err := json.NewDecoder(io.LimitReader(r.Body, 8<<20)).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid request: " + err.Error()})
		return
	}
	body, err := a.upstreamRequest(req)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
		return
	}
	payload, _ := json.Marshal(body)
	upReq, err := http.NewRequestWithContext(r.Context(), http.MethodPost, a.settings.ProviderURL+"/chat/completions", bytes.NewReader(payload))
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
		return
	}
	upReq.Header.Set("Authorization", "Bearer "+a.settings.apiKey)
	upReq.Header.Set("Content-Type", "application/json")
	upReq.Header.Set("Accept", "text/event-stream")
	// OpenRouter attribution headers (optional).
	upReq.Header.Set("X-Title", "Grafana Assistant (BYOK)")

	resp, err := a.client.Do(upReq)
	if err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": "provider request failed: " + err.Error()})
		return
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		msg, _ := io.ReadAll(io.LimitReader(resp.Body, 64<<10))
		log.DefaultLogger.Warn("Provider error", "status", resp.StatusCode, "body", string(msg))
		writeJSON(w, http.StatusBadGateway, map[string]any{"error": fmt.Sprintf("provider returned %d", resp.StatusCode), "detail": json.RawMessage(validJSONOr(msg))})
		return
	}

	// Relay the SSE stream, flushing each event so the browser sees tokens as they arrive.
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache")
	w.WriteHeader(http.StatusOK)
	flusher, _ := w.(http.Flusher)
	buf := make([]byte, 32<<10)
	for {
		n, readErr := resp.Body.Read(buf)
		if n > 0 {
			if _, err := w.Write(buf[:n]); err != nil {
				return
			}
			if flusher != nil {
				flusher.Flush()
			}
		}
		if readErr != nil {
			return
		}
	}
}

// validJSONOr returns b if it's valid JSON, otherwise b as a JSON string.
func validJSONOr(b []byte) []byte {
	if json.Valid(b) {
		return b
	}
	s, _ := json.Marshal(string(b))
	return s
}
