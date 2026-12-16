FROM golang:1.27.4-alpine AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY cmd ./cmd
COPY internal ./internal
RUN CGO_ENABLED=0 go test ./... && CGO_ENABLED=0 go build -trimpath -o /api ./cmd/api
FROM alpine:3.23
COPY --from=build /api /api
USER 10001
ENTRYPOINT ["/api"]
