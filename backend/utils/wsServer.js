const crypto = require('crypto');

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

function encodeFrame(opcode, payloadBuf) {
    const len = payloadBuf.length;
    let header;
    if (len < 126) {
        header = Buffer.alloc(2);
        header[0] = 0x80 | opcode;
        header[1] = len;
    } else if (len < 65536) {
        header = Buffer.alloc(4);
        header[0] = 0x80 | opcode;
        header[1] = 126;
        header.writeUInt16BE(len, 2);
    } else {
        header = Buffer.alloc(10);
        header[0] = 0x80 | opcode;
        header[1] = 127;
        header.writeBigUInt64BE(BigInt(len), 2);
    }
    return Buffer.concat([header, payloadBuf]);
}

function attachWebSocketServer(httpServer, { pathPrefix = '/ws/ai-help', onConnection, routes }) {
    const clients = new Set();

    httpServer.on('upgrade', async (req, socket, head) => {
        try {
            const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
            const handler = routes ? routes[urlObj.pathname] : (urlObj.pathname === pathPrefix ? onConnection : null);
            if (!handler) {
                socket.destroy();
                return;
            }
            const key = req.headers['sec-websocket-key'];
            if (!key) {
                socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
                socket.destroy();
                return;
            }
            const accept = crypto
                .createHash('sha1')
                .update(key + WS_GUID)
                .digest('base64');

            socket.write(
                'HTTP/1.1 101 Switching Protocols\r\n' +
                'Upgrade: websocket\r\n' +
                'Connection: Upgrade\r\n' +
                `Sec-WebSocket-Accept: ${accept}\r\n\r\n`
            );

            let buffer = head && head.length ? Buffer.from(head) : Buffer.alloc(0);
            let closed = false;

            const ws = {
                sendJson(obj) {
                    if (closed || socket.destroyed) return;
                    const payload = Buffer.from(JSON.stringify(obj), 'utf8');
                    socket.write(encodeFrame(0x1, payload));
                },
                close(code = 1000, reason = '') {
                    if (closed || socket.destroyed) return;
                    closed = true;
                    const reasonBuf = Buffer.from(reason, 'utf8');
                    const payload = Buffer.alloc(2 + reasonBuf.length);
                    payload.writeUInt16BE(code, 0);
                    reasonBuf.copy(payload, 2);
                    try {
                        socket.write(encodeFrame(0x8, payload));
                    } catch {}
                    socket.end();
                },
                onMessage: null,
                onClose: null,
            };

            clients.add(ws);

            socket.on('data', (chunk) => {
                buffer = Buffer.concat([buffer, chunk]);
                while (buffer.length >= 2) {
                    const b0 = buffer[0];
                    const b1 = buffer[1];
                    const opcode = b0 & 0x0f;
                    const masked = (b1 & 0x80) !== 0;
                    let payloadLen = b1 & 0x7f;
                    let offset = 2;
                    if (payloadLen === 126) {
                        if (buffer.length < 4) return;
                        payloadLen = buffer.readUInt16BE(2);
                        offset = 4;
                    } else if (payloadLen === 127) {
                        if (buffer.length < 10) return;
                        payloadLen = Number(buffer.readBigUInt64BE(2));
                        offset = 10;
                    }
                    const maskLen = masked ? 4 : 0;
                    if (buffer.length < offset + maskLen + payloadLen) return;

                    let payload = buffer.subarray(offset + maskLen, offset + maskLen + payloadLen);
                    if (masked) {
                        const mask = buffer.subarray(offset, offset + 4);
                        const unmasked = Buffer.alloc(payloadLen);
                        for (let i = 0; i < payloadLen; i++) {
                            unmasked[i] = payload[i] ^ mask[i % 4];
                        }
                        payload = unmasked;
                    }
                    buffer = buffer.subarray(offset + maskLen + payloadLen);

                    if (opcode === 0x8) {
                        ws.close(1000, 'bye');
                        return;
                    }
                    if (opcode === 0x9) {
                        if (!closed && !socket.destroyed) {
                            socket.write(encodeFrame(0xA, payload));
                        }
                        continue;
                    }
                    if (opcode === 0x1 && typeof ws.onMessage === 'function') {
                        ws.onMessage(payload.toString('utf8'));
                    }
                }
            });

            socket.on('close', () => {
                closed = true;
                clients.delete(ws);
                if (typeof ws.onClose === 'function') ws.onClose();
            });
            socket.on('error', () => {
                closed = true;
                clients.delete(ws);
            });

            await handler(ws, req, urlObj);
        } catch {
            try { socket.destroy(); } catch {}
        }
    });

    return {
        closeAll() {
            for (const ws of clients) {
                ws.close(1001, 'Server shutting down');
            }
            clients.clear();
        },
    };
}

module.exports = { attachWebSocketServer };
