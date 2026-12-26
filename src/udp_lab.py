"""SeaLink loopback UDP experiment. Standard library only, never sends off host.

Three sockets act as sender, impaired bridge and receiver. Each trial owns its
own bottleneck in each direction. Multiplexing independent trials saves time.
"""
import argparse
import csv
import hashlib
import heapq
import itertools
import json
import math
import random
import select
import socket
import struct
import time
import zlib
from pathlib import Path
from contextlib import ExitStack

ROOT = Path(__file__).resolve().parents[1]
BASE = ROOT / 'runs' / 'transport'
CHUNK = 1100
HDR = struct.Struct('!IBBHI')  # flow id, type, sequence, frame size, CRC32
DATA, PARITY, FIN, NACK, REPAIR, ACK = range(6)
POLICIES = ('plain', 'parity', 'selective', 'hybrid', 'paced')
# kbps, one-way ms, jitter bound ms, loss fraction, burst mode, FIFO capacity in bytes
PROFILES = {
    'clear': (4000, 10, 0, 0, False, 48000),
    'weak': (500, 35, 5, 0, False, 48000),
    'random': (500, 35, 5, .05, False, 48000),
    'burst': (500, 35, 5, .05, True, 48000),
    'congested': (500, 35, 5, 0, False, 16000),
}


# Pad short pieces with zeros by reading them as little-endian numbers.
def xor(parts):
    value = 0
    for part in parts:
        value ^= int.from_bytes(part, 'little')
    return value.to_bytes(CHUNK, 'little')


# Spread nearby packets across groups so one burst can hit different groups.
def blocks(count):
    # Interleave neighboring datagrams. One missing member per stripe is repairable.
    stripes = math.ceil(count / 6)
    return [list(range(start, count, stripes)) for start in range(stripes)]


class Assembly:
    """Reassemble one frame, accepting new data, retransmissions and parity.

    Each stripe repairs a single missing member. Trim a rebuilt last chunk
    to its original length before checking the complete frame against CRC32.
    """

    def __init__(self, size, crc):
        self.size, self.crc = size, crc
        self.groups = blocks(math.ceil(size / CHUNK))
        self.parts, self.checks = {}, {}
        self.rebuilt = 0

    def missing(self):
        return [i for i in range(math.ceil(self.size / CHUNK)) if i not in self.parts]

    def put(self, kind, seq, body):
        if kind in (DATA, REPAIR):
            if not 0 <= seq < math.ceil(self.size / CHUNK):
                return
            if len(body) != min(CHUNK, self.size - seq * CHUNK):
                return
            self.parts[seq] = body
        elif kind == PARITY and seq < len(self.groups) and len(body) == CHUNK:
            self.checks[seq] = body
        else:
            return
        for key, check in self.checks.items():
            indices = self.groups[key]
            lost = [i for i in indices if i not in self.parts]
            if len(lost) == 1:
                i = lost[0]
                data = xor([check] + [self.parts[j] for j in indices if i != j])
                self.parts[i] = data[:min(CHUNK, self.size - i * CHUNK)]
                self.rebuilt += 1
        if not self.missing():
            data = b''.join(self.parts[i] for i in range(len(self.parts)))
            if len(data) == self.size and zlib.crc32(data) == self.crc:
                return data


class Link:
    """One directional FIFO. Times are monotonic seconds, sizes are bytes.

    The serialization clock advances even for packets lost after queuing.
    The factor 125 converts decimal kilobits per second to bytes per second.
    """

    def __init__(self, profile, seed):
        self.rate, self.delay, self.jitter, self.loss, self.burst, self.capacity = PROFILES[profile]
        self.rng, self.timing = random.Random(seed), random.Random(seed+1000000)
        self.bad = self.rng.random() < self.loss
        self.free = self.arrival = 0
        self.queue_drops = self.random_drops = self.peak = 0

    def schedule(self, now, size):
        # Store and forward, drop tail. Random loss occurs after serialization.
        queued = max(0, self.free-now) * self.rate * 125
        if queued + size > self.capacity:
            self.queue_drops += 1
            return None
        self.peak = max(self.peak, round(queued + size))
        self.free = max(now, self.free) + size / (self.rate * 125)
        if self.burst:
            # Mean burst length three packets, stationary bad probability loss.
            lost = self.bad
            self.bad = self.rng.random() < (2/3 if self.bad else self.loss/(3*(1-self.loss)))
        else:
            lost = self.rng.random() < self.loss
        jitter = self.timing.uniform(-self.jitter, self.jitter)
        if lost:
            self.random_drops += 1
            return None
        self.arrival = max(self.arrival, self.free + (self.delay + jitter)/1000)
        return self.arrival


class Trial:
    """Track one transfer, including separate downlink and feedback queues.

    A verified arrival counts as delivery even if its ACK is lost. A FIN
    permits one list of missing fragments and one selective repair round.
    """

    def __init__(self, ident, row, payload, policy, profile, repeat, seed):
        assert 0 < len(payload) <= 25000 and hashlib.sha256(payload).hexdigest() == row['sha256']
        self.ident, self.row, self.policy, self.profile, self.repeat = ident, row, policy, profile, repeat
        self.source = payload
        self.pieces = [payload[i:i+CHUNK] for i in range(0,len(payload),CHUNK)]
        self.crc = zlib.crc32(payload)
        self.down, self.up = Link(profile, seed), Link(profile, seed+500000)
        self.rx = None
        self.packets = self.forward = self.reverse = self.repairs = self.parity = 0
        self.arrived = self.ack = None
        self.requested = False

    def packet(self, kind, idx=0, data=b''):
        packet = HDR.pack(self.ident, kind, idx, len(self.source), self.crc) + data
        # Include assumed UDP + IPv4 overhead once per transmitted datagram.
        self.packets += 1
        if kind in (ACK, NACK):
            self.reverse += len(packet)+28
        else:
            self.forward += len(packet)+28
        self.repairs += int(kind == REPAIR)
        self.parity += int(kind == PARITY)
        return packet

    def start(self, send):
        self.began = time.perf_counter()
        for i, chunk in enumerate(self.pieces):
            send(self.packet(DATA, i, chunk))
        if self.policy in ('parity','hybrid','paced'):
            for i, group in enumerate(blocks(len(self.pieces))):
                send(self.packet(PARITY,i,xor(self.pieces[j] for j in group)))
        if self.policy in ('selective','hybrid','paced'):
            send(self.packet(FIN))

    def receive(self, packet, send):
        flow, kind, seq, size, crc = HDR.unpack_from(packet)
        if flow != self.ident or self.arrived is not None:
            return
        if self.rx is None:
            self.rx = Assembly(size, crc)
        if (size,crc) != (self.rx.size,self.rx.crc):
            return
        if kind == FIN and not self.requested:
            self.requested = True
            missing = self.rx.missing()
            if missing:
                send(self.packet(NACK,0,bytes(missing)))
            return
        data = self.rx.put(kind,seq,packet[HDR.size:])
        if data is not None:
            self.arrived = time.perf_counter()
            assert data == self.source
            send(self.packet(ACK))

    def feedback(self, packet, send):
        # Only one retry round. A second NACK must not start a loop.
        flow,kind,*_ = HDR.unpack_from(packet)
        if flow != self.ident:
            return
        if kind == ACK:
            self.ack = time.perf_counter()
        elif kind == NACK and not self.repairs:
            for i in sorted(set(packet[HDR.size:])):
                if i < len(self.pieces):
                    send(self.packet(REPAIR,i,self.pieces[i]))

    def summary(self):
        r = self.row
        elapsed = lambda x: round(1000*(x-self.began),3) if x else ''
        return dict(profile=self.profile,repeat=self.repeat,policy=self.policy,
                    **{k:r[k] for k in ('group','name','cap','method','bytes','tp','fn','fp')},
                    packets=self.packets,forwardBytes=self.forward,reverseBytes=self.reverse,
                    parity=self.parity,repairs=self.repairs,recovered=self.rx.rebuilt if self.rx else 0,
                    queueDrops=self.down.queue_drops+self.up.queue_drops,
                    lossDrops=self.down.random_drops+self.up.random_drops,
                    peakQueue=self.down.peak,complete=int(self.arrived is not None),
                    deliveryMs=elapsed(self.arrived),ackMs=elapsed(self.ack))


def batch(trials):
    """Run independent flows together on three localhost sockets.

    Route packets by trial ID. The event heap schedules paced sends and
    delayed forwarding without blocking unrelated trial clocks.
    """
    active = {t.ident:t for t in trials}
    with ExitStack() as stack:
        def endpoint():
            sock = stack.enter_context(socket.socket(socket.AF_INET,socket.SOCK_DGRAM))
            sock.setsockopt(socket.SOL_SOCKET,socket.SO_RCVBUF,4*1024*1024)
            sock.bind(('127.0.0.1',0))
            sock.setblocking(False)
            return sock
        tx,bridge,rx = endpoint(),endpoint(),endpoint()
        forward,backward,relay = tx.getsockname(),rx.getsockname(),bridge.getsockname()
        pending, queue, serial = 0, [], itertools.count()
        def send(sock, data, addr):
            nonlocal pending
            if sock.sendto(data,addr) != len(data):
                raise IOError('Partial UDP send')
            pending += 1
        def to_rx(data):
            send(tx,data,relay)
        def to_tx(data):
            send(rx,data,relay)
        for t in trials:
            if t.policy == 'paced':
                # A sender-side 500 kbps token rate. No knowledge of the profile.
                # Initial burst: one packet. Feedback repairs are sent immediately.
                at = [time.perf_counter()]
                def paced(packet):
                    heapq.heappush(queue,(at[0],next(serial),packet,None))
                    at[0] += (len(packet)+28)/62500
                t.start(paced)
            else:
                t.start(to_rx)
        stop = time.perf_counter()+5
        while pending or queue:
            now = time.perf_counter()
            if now>stop:
                raise RuntimeError('Unexpected local UDP loss or stalled bridge. Reduce --batch.')
            while queue and queue[0][0] <= now:
                _,_,packet,dest=heapq.heappop(queue)
                if dest is None:
                    to_rx(packet)
                else:
                    send(bridge,packet,dest)
            delay = min(.05,max(0,queue[0][0]-now)) if queue else .05
            if not pending and not queue:
                break
            for s in select.select([bridge,rx,tx],[],[],delay)[0]:
                while True:
                    try:
                        data,addr=s.recvfrom(2048)
                    except BlockingIOError:
                        break
                    pending-=1
                    t=active[HDR.unpack_from(data)[0]]
                    if s is bridge:
                        link,dest=(t.down,backward) if addr==forward else (t.up,forward)
                        due=link.schedule(time.perf_counter(),len(data)+28)
                        if due is not None:
                            heapq.heappush(queue,(due,next(serial),data,dest))
                    elif s is rx:
                        t.receive(data,to_tx)
                    else:
                        t.feedback(data,to_rx)
    return [t.summary() for t in trials]


# Send the same bytes with each method. Only the packet rules change.
def run():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--batch',type=int,default=32)
    p.add_argument('--repeats',type=int,default=5)
    p.add_argument('--photos',type=int,default=32)
    p.add_argument('--out',type=Path,default=BASE/'udp.csv')
    args=p.parse_args()
    assert 1<=args.batch<=40 and 1<=args.repeats<=100 and 1<=args.photos<=63
    records=[json.loads(x) for x in (BASE/'detections.jsonl').read_text().splitlines()]
    assert len(records)==252 and len({(r['id'],r['cap'],r['method']) for r in records})==252
    # Systematic sample across the entire ordered pilot and extra set.
    ids={1+(i*63)//args.photos for i in range(args.photos)}
    sample=[(r,(BASE/'payloads'/r['file']).read_bytes()) for r in records if r['id'] in ids]
    assert len(sample)==args.photos*4
    args.out.parent.mkdir(parents=True,exist_ok=True)
    writer=None
    ident=0
    with args.out.open('w',newline='') as f:
        for j,profile in enumerate(PROFILES):
            for rep in range(args.repeats):
                jobs=[]
                for r,raw in sample:
                    seed=353+j*100000+rep*1000+r['id']
                    for policy in POLICIES:
                        ident+=1
                        jobs.append(Trial(ident,r,raw,policy,profile,rep,seed))
                random.Random(353+rep).shuffle(jobs)
                for pos in range(0,len(jobs),args.batch):
                    for row in batch(jobs[pos:pos+args.batch]):
                        if writer is None:
                            writer=csv.DictWriter(f,fieldnames=row.keys(),lineterminator='\n')
                            writer.writeheader()
                        writer.writerow(row)
                f.flush()
                print(profile,rep+1,'complete',ident,flush=True)


if __name__=='__main__':
    run()
