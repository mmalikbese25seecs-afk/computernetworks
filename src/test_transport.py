"""Deterministic protocol and measurement regressions."""
import hashlib
import unittest
import zlib
from udp_lab import Assembly, Link, Trial, batch, blocks, xor, DATA, PARITY, CHUNK, POLICIES
from transport_report import ap


# Test the packet rules using known bytes so a wrong repair is easy to spot.
class ProtocolTests(unittest.TestCase):
    def setUp(self):
        self.data=bytes(range(251))*63
        self.parts=[self.data[i:i+CHUNK] for i in range(0,len(self.data),CHUNK)]
        self.groups=blocks(len(self.parts))
        self.rx=Assembly(len(self.data),zlib.crc32(self.data))

    def test_interleaved_burst_with_short_tail(self):
        for i,part in enumerate(self.parts[:-len(self.groups)]):
            self.assertIsNone(self.rx.put(DATA,i,part))
        for i,g in enumerate(self.groups):
            result=self.rx.put(PARITY,i,xor(self.parts[j] for j in g))
        self.assertEqual(result,self.data)
        self.assertEqual(self.rx.rebuilt,len(self.groups))

    def test_same_stripe_requires_repair(self):
        missing=self.groups[0][:2]
        for i,part in enumerate(self.parts):
            if i not in missing:
                self.rx.put(DATA,i,part)
        check=xor(self.parts[j] for j in self.groups[0])
        self.assertIsNone(self.rx.put(PARITY,0,check))
        self.assertEqual(self.rx.missing(),missing)
        self.assertEqual(self.rx.put(DATA,missing[0],self.parts[missing[0]]),self.data)

    def test_reordered_duplicate_and_invalid(self):
        for i in (99, 0, -1):
            self.assertIsNone(self.rx.put(DATA,i,b'bad'))
        self.assertIsNone(self.rx.put(DATA,1,self.parts[1]))
        for i in reversed(range(len(self.parts))):
            result=self.rx.put(DATA,i,self.parts[i])
        self.assertEqual(result,self.data)

    def test_corruption_does_not_pass(self):
        self.rx.put(DATA,0,b'x'*CHUNK)
        for i,part in enumerate(self.parts[1:],1):
            self.assertIsNone(self.rx.put(DATA,i,part))

    def test_link_accounting(self):
        link=Link('clear',353)
        self.assertAlmostEqual(link.schedule(0,1000),.012)
        self.assertAlmostEqual(link.schedule(0,1000),.014)
        link=Link('congested',353)
        self.assertIsNotNone(link.schedule(0,16000))
        self.assertIsNone(link.schedule(0,1))
        self.assertIsNotNone(link.schedule(1,1))
        self.assertEqual(link.queue_drops,1)

    def test_seeded_loss(self):
        def trace():
            link=Link('burst',101)
            return [link.schedule(i,1100) for i in range(800)]
        self.assertEqual(trace(),trace())
        self.assertIn(None,trace())

    def test_endpoints(self):
        row=dict(group='test',name='test',cap=25,method='ROI',bytes=len(self.data),
                 tp=0,fp=0,fn=0,sha256=hashlib.sha256(self.data).hexdigest())
        result=batch([Trial(i,row,self.data,p,'clear',0,1) for i,p in enumerate(POLICIES)])
        self.assertTrue(all(r['complete'] and r['ackMs']>=r['deliveryMs'] for r in result))
        self.assertEqual(result[0]['forwardBytes'],len(self.data)+40*len(self.parts))
        self.assertEqual(result[0]['reverseBytes'],40)

    def test_ap(self):
        box=dict(x=1,y=1,w=2,h=2,score=.7)
        self.assertEqual(ap([dict(truth=[box],pred=[box])],.5),1)
        self.assertEqual(ap([dict(truth=[box],pred=[])],.5),0)
        self.assertEqual(ap([dict(truth=[box],pred=[dict(box,x=5,score=.9),box])],.5),.5)


if __name__=='__main__':
    unittest.main()
