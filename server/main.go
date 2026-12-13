// Command server polls live cricket and football scores and streams them to the Scoreline app.
//
//	source (espn) --poller--> hub --api--> WebSocket clients
package main

import (
	"cmp"
	"context"
	"errors"
	"log/slog"
	"net"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/ShubhJ46/scoreline/server/internal/api"
	"github.com/ShubhJ46/scoreline/server/internal/espn"
	"github.com/ShubhJ46/scoreline/server/internal/hub"
	"github.com/ShubhJ46/scoreline/server/internal/match"
	"github.com/ShubhJ46/scoreline/server/internal/poller"
)

func main() {
	log := slog.New(slog.NewTextHandler(os.Stderr, nil))
	if err := run(log); err != nil {
		log.Error("server stopped", "err", err)
		os.Exit(1)
	}
}

// staleAfter: a sport with no successful poll for this long is reported unhealthy by /status
// (two missed idle polls, plus slack).
const staleAfter = 2*poller.IdleInterval + time.Minute

func run(log *slog.Logger) error {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	h := hub.New()
	src := espn.NewClient(log)
	for _, sport := range match.Sports {
		go poller.Run(ctx, src, h, sport, log)
	}

	srv := &http.Server{
		Addr:              ":" + cmp.Or(os.Getenv("PORT"), "8080"),
		Handler:           api.NewHandler(h, staleAfter),
		ReadHeaderTimeout: 10 * time.Second,
		BaseContext:       func(net.Listener) context.Context { return ctx }, // shutdown also ends WebSocket streams
	}
	errc := make(chan error, 1)
	go func() { errc <- srv.ListenAndServe() }()
	log.Info("listening", "addr", srv.Addr)

	select {
	case err := <-errc:
		return err // could not start, e.g. port in use
	case <-ctx.Done():
	}
	shutdownCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if err := srv.Shutdown(shutdownCtx); err != nil {
		return err
	}
	if err := <-errc; !errors.Is(err, http.ErrServerClosed) {
		return err
	}
	return nil
}
