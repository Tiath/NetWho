//go:build !linux

package collector

import "errors"

// New is only implemented on Linux; use -demo elsewhere.
func New(opts Options) (Collector, error) {
	return nil, errors.New("real collector needs Linux (conntrack); run with -demo on this OS")
}
