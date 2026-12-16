import { ipv4, type NetworkProbe } from "./networkSimulation";

function checksum(view: DataView, from: number, to: number) {
  let sum = 0;
  for (let offset = from; offset < to; offset += 2) sum += view.getUint16(offset, false);
  while (sum >>> 16) sum = (sum & 0xffff) + (sum >>> 16);
  return ~sum & 0xffff;
}

export function makePingCapture(probe: NetworkProbe, now = Date.now()): ArrayBuffer | undefined {
  if (!probe.reply || probe.trace) return undefined;
  const packets = [probe.request, probe.reply].flatMap((trace, index) => {
    const source = ipv4(trace.sourceIP ?? "");
    const target = ipv4(trace.targetIP ?? "");
    return trace.ok && source !== null && target !== null
      ? [{ source, target, reply: index === 1, ttl: trace.hops[0]?.ttl ?? trace.ttl }]
      : [];
  });
  if (!packets.length) return undefined;

  const packetSize = 28;
  const buffer = new ArrayBuffer(24 + packets.length * (16 + packetSize));
  const file = new DataView(buffer);
  file.setUint32(0, 0xa1b2c3d4, true);
  file.setUint16(4, 2, true);
  file.setUint16(6, 4, true);
  file.setUint32(16, 65535, true);
  file.setUint32(20, 101, true); // LINKTYPE_RAW: an IPv4 packet without an Ethernet header.
  packets.forEach(({ source, target, reply, ttl }, index) => {
    const offset = 24 + index * (16 + packetSize);
    const timestamp = now + index;
    file.setUint32(offset, Math.floor(timestamp / 1000), true);
    file.setUint32(offset + 4, (timestamp % 1000) * 1000, true);
    file.setUint32(offset + 8, packetSize, true);
    file.setUint32(offset + 12, packetSize, true);
    const packet = new DataView(buffer, offset + 16, packetSize);
    packet.setUint8(0, 0x45);
    packet.setUint16(2, packetSize);
    packet.setUint16(4, index + 1);
    packet.setUint8(8, ttl);
    packet.setUint8(9, 1);
    packet.setUint32(12, source);
    packet.setUint32(16, target);
    packet.setUint16(10, checksum(packet, 0, 20));
    packet.setUint8(20, reply ? 0 : 8);
    packet.setUint16(24, 1);
    packet.setUint16(26, 1);
    packet.setUint16(22, checksum(packet, 20, 28));
  });
  return buffer;
}
