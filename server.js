const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFile } = require('node:child_process');

const PORT = 3000;

const server = http.createServer((req, res) => {
  if (req.method === 'GET' && req.url === '/') {
    const html = fs.readFileSync(path.join(__dirname, 'index.html'));
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(html);
  }

  if (req.method === 'POST' && req.url === '/compile') {
    let body = '';
    req.on('data', chunk => {
      body += chunk;
      if (body.length > 2 * 1024 * 1024) req.destroy();
    });

    req.on('end', () => {
      let tmpDir = '';
      try {
        const { code, fqbn } = JSON.parse(body);
        if (!code || typeof code !== 'string') {
          res.writeHead(400);
          return res.end('Missing sketch code.');
        }
        if (!fqbn || !/^[a-zA-Z0-9_:-]+$/.test(fqbn)) {
          res.writeHead(400);
          return res.end('Invalid board FQBN.');
        }

        tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'esp32-build-'));
        const sketchDir = path.join(tmpDir, 'sketch');
        const outDir = path.join(tmpDir, 'out');
        fs.mkdirSync(sketchDir);
        fs.mkdirSync(outDir);
        fs.writeFileSync(path.join(sketchDir, 'sketch.ino'), code, 'utf8');

        execFile(
          'arduino-cli',
          ['compile', '--fqbn', fqbn, '--output-dir', outDir, sketchDir],
          { maxBuffer: 10 * 1024 * 1024 },
          (err, stdout, stderr) => {
            try {
              if (err) {
                res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
                return res.end(stderr || stdout || err.message);
              }

              const binPath = path.join(outDir, 'sketch.ino.merged.bin');
              if (!fs.existsSync(binPath)) {
                res.writeHead(500, { 'Content-Type': 'text/plain' });
                return res.end('Build succeeded, but sketch.ino.merged.bin was not found.');
              }

              const firmware = fs.readFileSync(binPath);
              res.writeHead(200, {
                'Content-Type': 'application/octet-stream',
                'Content-Length': firmware.length,
              });
              res.end(firmware);
            } finally {
              fs.rmSync(tmpDir, { recursive: true, force: true });
            }
          }
        );
      } catch (e) {
        if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true });
        res.writeHead(400, { 'Content-Type': 'text/plain' });
        res.end('Bad request: ' + e.message);
      }
    });
    return;
  }

  res.writeHead(404);
  res.end('Not found');
});

server.listen(PORT, () => {
  console.log(`All-in-one ESP32 flasher running at http://localhost:${PORT}`);
});
