package store

import (
	"path/filepath"
	"testing"
	"time"

	"netwho/internal/model"
)

func TestSummaryPrevPeriodAndGlobalViews(t *testing.T) {
	s, err := Open(filepath.Join(t.TempDir(), "q.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()

	nginx := model.Service{Key: "systemd:nginx", Name: "nginx", Kind: model.KindSystemd}
	wp := model.Service{Key: "docker:wp", Name: "wp", Kind: model.KindDocker}

	now := time.Now().Unix()
	curHour := now - now%3600
	prevHour := curHour - 3600

	// Previous 1h window
	cPrev := NewChunk(prevHour)
	cPrev.Services[nginx.Key] = nginx
	cPrev.Svc[nginx.Key] = &RxTx{Rx: 100, Tx: 400}
	cPrev.Nic[NicKey{Iface: "eth0", Ext: true}] = &RxTx{Rx: 110, Tx: 420}
	if err := s.Write(cPrev); err != nil {
		t.Fatal(err)
	}

	// Current 1h window with multiple IPs in the same /24 & /48, shared peer across services
	cCur := NewChunk(curHour + 120)
	cCur.Services[nginx.Key] = nginx
	cCur.Services[wp.Key] = wp
	cCur.Svc[nginx.Key] = &RxTx{Rx: 300, Tx: 900}
	cCur.Svc[wp.Key] = &RxTx{Rx: 50, Tx: 150}
	cCur.Nic[NicKey{Iface: "eth0", Ext: true}] = &RxTx{Rx: 360, Tx: 1080}

	cCur.Remotes[RemoteKey{nginx.Key, "203.0.113.10"}] = &RxTx{Rx: 100, Tx: 300}
	cCur.Remotes[RemoteKey{nginx.Key, "203.0.113.25"}] = &RxTx{Rx: 200, Tx: 600}
	cCur.Remotes[RemoteKey{wp.Key, "203.0.113.10"}] = &RxTx{Rx: 30, Tx: 70}
	cCur.Remotes[RemoteKey{wp.Key, "2001:db8:abcd:1234::1"}] = &RxTx{Rx: 10, Tx: 40}
	cCur.Remotes[RemoteKey{wp.Key, "2001:db8:abcd:9999::2"}] = &RxTx{Rx: 10, Tx: 40}

	cCur.Ports[PortKey{nginx.Key, "tcp", model.DirIn, 443}] = &RxTx{Rx: 300, Tx: 900}
	cCur.Ports[PortKey{wp.Key, "tcp", model.DirIn, 443}] = &RxTx{Rx: 50, Tx: 150}
	cCur.Ports[PortKey{wp.Key, "tcp", model.DirOut, 80}] = &RxTx{Rx: 5, Tx: 15}
	if err := s.Write(cCur); err != nil {
		t.Fatal(err)
	}

	sum, err := s.Summary(curHour, curHour+3600, 7*24*time.Hour, 4)
	if err != nil {
		t.Fatal(err)
	}
	if !sum.PrevActive || sum.PrevNic.Rx != 110 || sum.PrevNic.Tx != 420 {
		t.Fatalf("unexpected prev period baseline: active=%v nic=%+v", sum.PrevActive, sum.PrevNic)
	}
	if len(sum.Services) != 2 || sum.Services[0].LastSeen != curHour+120 {
		t.Fatalf("unexpected services summary: %+v", sum.Services)
	}

	// Single-IP global remotes: 203.0.113.10 touched both nginx and wp
	rems, err := s.GlobalRemotes(curHour, curHour+3600, false, 20)
	if err != nil {
		t.Fatal(err)
	}
	if len(rems) != 4 {
		t.Fatalf("single-IP remotes = %d, want 4", len(rems))
	}
	var shared *GlobalRemote
	for i := range rems {
		if rems[i].IP == "203.0.113.10" {
			shared = &rems[i]
		}
	}
	if shared == nil || shared.SvcCount != 2 || shared.Rx != 130 || shared.Tx != 370 {
		t.Fatalf("shared remote 203.0.113.10 = %+v", shared)
	}

	// Subnet-grouped global remotes: two /24 IPv4s collapse into 203.0.113.0/24, two IPv6 /64s collapse into /48
	subRems, err := s.GlobalRemotes(curHour, curHour+3600, true, 20)
	if err != nil {
		t.Fatal(err)
	}
	if len(subRems) != 2 {
		t.Fatalf("subnet remotes = %d, want 2: %+v", len(subRems), subRems)
	}
	if subRems[0].IP != "203.0.113.0/24" || subRems[0].IPCount != 2 || subRems[0].SvcCount != 2 {
		t.Errorf("top subnet = %+v, want 203.0.113.0/24 (2 IPs, 2 svcs)", subRems[0])
	}
	if subRems[1].IP != "2001:db8:abcd::/48" || subRems[1].IPCount != 2 {
		t.Errorf("v6 subnet = %+v, want 2001:db8:abcd::/48 (2 IPs)", subRems[1])
	}

	// ServiceDetail with subnet=true
	det, err := s.ServiceDetail(nginx.Key, curHour, curHour+3600, true, 20)
	if err != nil {
		t.Fatal(err)
	}
	if len(det.Remotes) != 1 || det.Remotes[0].IP != "203.0.113.0/24" || det.Remotes[0].IPCount != 2 {
		t.Errorf("service detail subnet remotes = %+v", det.Remotes)
	}

	// GlobalPorts
	ports, err := s.GlobalPorts(curHour, curHour+3600, 20)
	if err != nil {
		t.Fatal(err)
	}
	if len(ports) != 2 || ports[0].Port != 443 || ports[0].SvcCount != 2 {
		t.Fatalf("global ports = %+v", ports)
	}
}
