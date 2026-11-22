package config

import (
	"os"
	"path/filepath"
	"strconv"
)

type Config struct {
	Addr        string
	DatabaseURL string
	ModelsDir   string
	// WebDir holds the built frontend; empty means the API is served alone.
	WebDir       string
	StagingDir   string
	Connections  int
	OllamaWebURL string
	RegistryURL  string
	OllamaURL    string
}

func Load() Config {
	home, _ := os.UserHomeDir()
	models := env("OLLAMA_MODELS_DIR", filepath.Join(home, ".ollama", "models"))
	conns, err := strconv.Atoi(env("DOWNLOAD_CONNECTIONS", "4"))
	if err != nil || conns < 1 {
		conns = 4
	}
	return Config{
		Addr:         env("ADDR", ":3470"),
		DatabaseURL:  env("DATABASE_URL", "postgres://ai_model_downloader:ai_model_downloader@localhost:5432/ai_model_downloader?sslmode=disable"),
		ModelsDir:    models,
		WebDir:       os.Getenv("WEB_DIR"),
		StagingDir:   env("STAGING_DIR", filepath.Join(models, ".downloader-staging")),
		Connections:  conns,
		OllamaWebURL: env("OLLAMA_WEB_URL", "https://ollama.com"),
		RegistryURL:  env("OLLAMA_REGISTRY_URL", "https://registry.ollama.ai"),
		OllamaURL:    env("OLLAMA_URL", "http://localhost:11434"),
	}
}

func env(key, def string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return def
}
