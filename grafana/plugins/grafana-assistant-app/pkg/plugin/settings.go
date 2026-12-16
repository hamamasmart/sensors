package plugin

import (
	"encoding/json"
	"fmt"
	"strings"

	"github.com/grafana/grafana-plugin-sdk-go/backend"
)

// Model is a model the admin allows users to pick.
type Model struct {
	// ID is the provider's model ID, e.g. "deepseek/deepseek-v4.1-flash-1214".
	ID string `json:"id"`
	// Label is shown in the model picker.
	Label string `json:"label"`
	// Reasoning reports whether the model accepts a reasoning effort.
	Reasoning bool `json:"reasoning"`
}

// Settings is the plugin's org-level configuration (jsonData + secureJsonData).
type Settings struct {
	// ProviderURL is the OpenAI-compatible base URL (OpenRouter by default).
	ProviderURL string `json:"providerUrl"`
	// Models are the models users may pick; the first is the default.
	Models []Model `json:"models"`
	// DefaultModel is the default model ID (must be one of Models).
	DefaultModel string `json:"defaultModel"`
	// DefaultEffort is the default reasoning effort.
	DefaultEffort string `json:"defaultEffort"`
	// OrgRules are instructions from the admin for every conversation.
	OrgRules string `json:"orgRules"`

	apiKey string
}

const defaultProviderURL = "https://openrouter.ai/api/v1"

// Efforts are the reasoning efforts users can pick ("none" turns reasoning off).
var Efforts = []string{"none", "low", "medium", "high"}

func loadSettings(s backend.AppInstanceSettings) (Settings, error) {
	var out Settings
	if len(s.JSONData) > 0 {
		if err := json.Unmarshal(s.JSONData, &out); err != nil {
			return out, fmt.Errorf("parse settings: %w", err)
		}
	}
	out.apiKey = s.DecryptedSecureJSONData["apiKey"]
	if out.ProviderURL == "" {
		out.ProviderURL = defaultProviderURL
	}
	out.ProviderURL = strings.TrimSuffix(out.ProviderURL, "/")
	if len(out.Models) == 0 {
		out.Models = []Model{{ID: "deepseek/deepseek-v4.1-flash-1214", Label: "DeepSeek V4.1 Flash", Reasoning: true}}
	}
	if out.model(out.DefaultModel) == nil {
		out.DefaultModel = out.Models[0].ID
	}
	if !validEffort(out.DefaultEffort) {
		out.DefaultEffort = "low"
	}
	return out, nil
}

// model returns the allowed model with this ID, or nil.
func (s Settings) model(id string) *Model {
	for i := range s.Models {
		if s.Models[i].ID == id {
			return &s.Models[i]
		}
	}
	return nil
}

func validEffort(e string) bool {
	for _, x := range Efforts {
		if x == e {
			return true
		}
	}
	return false
}
