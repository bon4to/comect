# Built on the runner's own architecture and cross-compiled, so arm64 images need no emulation.
FROM --platform=$BUILDPLATFORM golang:1.27-alpine AS build
ARG TARGETOS TARGETARCH
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 GOOS=$TARGETOS GOARCH=$TARGETARCH go build -trimpath -ldflags="-s -w" -o /comect .

FROM gcr.io/distroless/static:nonroot
COPY --from=build /comect /comect
EXPOSE 8080
ENTRYPOINT ["/comect"]
