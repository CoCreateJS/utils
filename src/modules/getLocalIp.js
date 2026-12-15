import dgram from 'node:dgram';
import os from 'node:os';

function getRouteAddress(type, host) {
    return new Promise(resolve => {
        const socket = dgram.createSocket(type);
        const finish = address => {
            socket.off('error', onError);
            try { socket.close(); } catch {}
            resolve(address);
        };
        const onError = () => finish(null);
        socket.once('error', onError);
        try {
            socket.connect(53, host, () => {
                const { address } = socket.address();
                finish(address === '::' || address === '0.0.0.0' ? null : address);
            });
        }
        catch { finish(null); }
    });
}

function getUnambiguousLocalIP() {
    const addresses = Object.values(os.networkInterfaces()).flat()
        .filter(info => !info.internal &&
            (info.family === 'IPv4' || info.family === 4 ||
                (info.family === 'IPv6' || info.family === 6) &&
                !info.address.toLowerCase().startsWith('fe80:')))
        .map(info => info.address);
    return new Set(addresses).size === 1 ? addresses[0] : null;
}

export async function getLocalIp() {
    return await getRouteAddress('udp4', '1.1.1.1') ||
        await getRouteAddress('udp6', '2606:4700:4700::1111') ||
        getUnambiguousLocalIP();
}
