package plugin

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/grafana/grafana-plugin-sdk-go/backend"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func newTestApp(t *testing.T, jsonData string, key string) *App {
	t.Helper()
	inst, err := NewApp(context.Background(), backend.AppInstanceSettings{
		JSONData:                []byte(jsonData),
		DecryptedSecureJSONData: map[string]string{"apiKey": key},
	})
	require.NoError(t, err)
	return inst.(*App)
}

func call(t *testing.T, a *App, method, path, body string, user *backend.User) *httptest.ResponseRecorder {
	t.Helper()
	mux := http.NewServeMux()
	a.routes(mux)
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	if user != nil {
		req = req.WithContext(backend.WithUser(req.Context(), user))
	}
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	return rec
}

func TestSettingsDefaults(t *testing.T) {
	s, err := loadSettings(backend.AppInstanceSettings{})
	require.NoError(t, err)
	assert.Equal(t, defaultProviderURL, s.ProviderURL)
	require.Len(t, s.Models, 1)
	assert.Equal(t, s.Models[0].ID, s.DefaultModel)
	assert.Equal(t, "low", s.DefaultEffort)

	s, err = loadSettings(backend.AppInstanceSettings{JSONData: []byte(`{"providerUrl":"http://x/v1/","models":[{"id":"a"},{"id":"b"}],"defaultModel":"zzz","defaultEffort":"extreme"}`)})
	require.NoError(t, err)
	assert.Equal(t, "http://x/v1", s.ProviderURL)
	assert.Equal(t, "a", s.DefaultModel, "an unknown default falls back to the first model")
	assert.Equal(t, "low", s.DefaultEffort)
}

func TestConfigReportsAdminAndModels(t *testing.T) {
	a := newTestApp(t, `{"models":[{"id":"m1","label":"M1","reasoning":true}],"orgRules":"Be brief."}`, "k")
	var cfg map[string]any
	rec := call(t, a, http.MethodGet, "/config", "", &backend.User{Login: "x", Role: "Admin"})
	require.Equal(t, http.StatusOK, rec.Code)
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &cfg))
	assert.Equal(t, true, cfg["isAdmin"])
	assert.Equal(t, true, cfg["configured"])
	assert.Equal(t, "Be brief.", cfg["orgRules"])
	assert.Equal(t, "m1", cfg["defaultModel"])

	rec = call(t, a, http.MethodGet, "/config", "", &backend.User{Login: "y", Role: "Viewer"})
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &cfg))
	assert.Equal(t, false, cfg["isAdmin"])
}

func TestUpstreamRequest(t *testing.T) {
	a := newTestApp(t, `{"models":[{"id":"r","reasoning":true},{"id":"plain"}],"defaultEffort":"medium","orgRules":"Use metric units."}`, "k")
	msgs := []json.RawMessage{json.RawMessage(`{"role":"system","content":"sys"}`), json.RawMessage(`{"role":"user","content":"hi"}`)}

	body, err := a.upstreamRequest(chatRequest{Model: "r", Effort: "high", Messages: msgs, Tools: json.RawMessage(`[{"type":"function"}]`)})
	require.NoError(t, err)
	assert.Equal(t, "r", body["model"])
	assert.Equal(t, map[string]any{"effort": "high"}, body["reasoning"])
	assert.Equal(t, true, body["stream"])
	assert.NotNil(t, body["tools"])
	messages := body["messages"].([]any)
	require.Len(t, messages, 3, "org rules come first, as their own system message")
	assert.Contains(t, messages[0].(map[string]string)["content"], "Use metric units.")

	body, err = a.upstreamRequest(chatRequest{Model: "r", Effort: "bogus", Messages: msgs})
	require.NoError(t, err)
	assert.Equal(t, map[string]any{"effort": "medium"}, body["reasoning"], "an invalid effort uses the default")
	_, hasTools := body["tools"]
	assert.False(t, hasTools)

	body, err = a.upstreamRequest(chatRequest{Model: "r", Effort: "none", Messages: msgs})
	require.NoError(t, err)
	assert.Equal(t, map[string]any{"effort": "none", "exclude": true}, body["reasoning"])

	body, err = a.upstreamRequest(chatRequest{Model: "plain", Effort: "high", Messages: msgs})
	require.NoError(t, err)
	assert.Nil(t, body["reasoning"], "no reasoning for models that don't support it")

	body, err = a.upstreamRequest(chatRequest{Messages: msgs})
	require.NoError(t, err)
	assert.Equal(t, "r", body["model"], "empty model uses the default")

	_, err = a.upstreamRequest(chatRequest{Model: "not-allowed", Messages: msgs})
	assert.ErrorContains(t, err, "not allowed")
	_, err = a.upstreamRequest(chatRequest{Model: "r"})
	assert.Error(t, err)
}

func TestChatStreamsFromProvider(t *testing.T) {
	var got map[string]any
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		assert.Equal(t, "/v1/chat/completions", r.URL.Path)
		assert.Equal(t, "Bearer secret", r.Header.Get("Authorization"))
		_ = json.NewDecoder(r.Body).Decode(&got)
		w.Header().Set("Content-Type", "text/event-stream")
		_, _ = io.WriteString(w, "data: {\"choices\":[{\"delta\":{\"content\":\"hi\"}}]}\n\ndata: [DONE]\n\n")
	}))
	defer provider.Close()

	a := newTestApp(t, `{"providerUrl":"`+provider.URL+`/v1","models":[{"id":"m"}]}`, "secret")
	rec := call(t, a, http.MethodPost, "/chat/completions", `{"model":"m","messages":[{"role":"user","content":"x"}]}`, nil)
	require.Equal(t, http.StatusOK, rec.Code, rec.Body.String())
	assert.Equal(t, "text/event-stream", rec.Header().Get("Content-Type"))
	assert.Contains(t, rec.Body.String(), `"content":"hi"`)
	assert.Equal(t, "m", got["model"])
}

func TestChatErrors(t *testing.T) {
	a := newTestApp(t, `{"models":[{"id":"m"}]}`, "")
	assert.Equal(t, http.StatusServiceUnavailable, call(t, a, http.MethodPost, "/chat/completions", `{}`, nil).Code)

	a = newTestApp(t, `{"models":[{"id":"m"}]}`, "k")
	assert.Equal(t, http.StatusBadRequest, call(t, a, http.MethodPost, "/chat/completions", `{"model":"other","messages":[{}]}`, nil).Code)
	assert.Equal(t, http.StatusBadRequest, call(t, a, http.MethodPost, "/chat/completions", `not json`, nil).Code)

	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusPaymentRequired)
		_, _ = io.WriteString(w, `{"error":{"message":"Insufficient credits"}}`)
	}))
	defer provider.Close()
	a = newTestApp(t, `{"providerUrl":"`+provider.URL+`","models":[{"id":"m"}]}`, "k")
	rec := call(t, a, http.MethodPost, "/chat/completions", `{"messages":[{"role":"user","content":"x"}]}`, nil)
	assert.Equal(t, http.StatusBadGateway, rec.Code)
	assert.Contains(t, rec.Body.String(), "Insufficient credits")
}

func TestSDKEndpoints(t *testing.T) {
	a := newTestApp(t, `{}`, "k")
	var limits struct {
		Status string `json:"status"`
		Data   struct {
			Total, Limit int
			Month        string
		} `json:"data"`
	}
	require.NoError(t, json.Unmarshal(call(t, a, http.MethodGet, "/api/v1/usage/limits/prompt", "", nil).Body.Bytes(), &limits))
	assert.Equal(t, "success", limits.Status)
	assert.Zero(t, limits.Data.Limit, "no limit for BYOK")
	assert.NotEmpty(t, limits.Data.Month)

	var terms struct {
		Data map[string]any `json:"data"`
	}
	require.NoError(t, json.Unmarshal(call(t, a, http.MethodGet, "/api/v1/settings/terms", "", nil).Body.Bytes(), &terms))
	assert.Equal(t, true, terms.Data["acceptedTermsAndConditions"])

	assert.Equal(t, http.StatusNoContent, call(t, a, http.MethodPost, "/api/events/chats/abc", "{}", nil).Code)
	assert.Equal(t, http.StatusNotImplemented, call(t, a, http.MethodGet, "/api/v2/investigations", "", nil).Code)
	assert.Equal(t, http.StatusNotImplemented, call(t, a, http.MethodPost, "/api/v1/durable-agents/x", "", nil).Code)
}

func TestHealth(t *testing.T) {
	res, err := newTestApp(t, `{}`, "").CheckHealth(context.Background(), nil)
	require.NoError(t, err)
	assert.Equal(t, backend.HealthStatusError, res.Status)
	res, err = newTestApp(t, `{}`, "k").CheckHealth(context.Background(), nil)
	require.NoError(t, err)
	assert.Equal(t, backend.HealthStatusOk, res.Status)
}
