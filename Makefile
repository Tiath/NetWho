VERSION ?= $(shell date +%Y%m%d)-$(shell git rev-parse --short HEAD 2>/dev/null || echo local)
LDFLAGS := -s -w -X main.version=$(VERSION)

.PHONY: build linux demo vet clean

build:
	go build -ldflags "$(LDFLAGS)" -o dist/netwho ./cmd/netwho

# static binaries for the VPS (pure Go, no cgo)
linux:
	CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -ldflags "$(LDFLAGS)" -o dist/netwho-linux-amd64 ./cmd/netwho
	CGO_ENABLED=0 GOOS=linux GOARCH=arm64 go build -ldflags "$(LDFLAGS)" -o dist/netwho-linux-arm64 ./cmd/netwho

# try the panel locally with simulated traffic
demo: build
	./dist/netwho -demo -listen 127.0.0.1:8090

vet:
	go vet ./... && GOOS=linux go vet ./...

clean:
	rm -rf dist data-demo
