# Two stages: build a static binary, then ship it alone on a minimal image (CA certificates included,
# needed to call ESPN over HTTPS; runs as a non-root user).
FROM golang:1.27 AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /scoreline-server .

FROM gcr.io/distroless/static-debian12:nonroot
COPY --from=build /scoreline-server /scoreline-server
EXPOSE 8080
ENTRYPOINT ["/scoreline-server"]
