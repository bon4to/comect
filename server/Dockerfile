FROM golang:1.27-alpine AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 go build -ldflags="-s -w" -o /connect .

FROM gcr.io/distroless/static
COPY --from=build /connect /connect
EXPOSE 8080
USER nonroot
ENTRYPOINT ["/connect"]
