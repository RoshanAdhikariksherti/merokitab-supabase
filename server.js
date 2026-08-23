const http = require('http');
const fs = require('fs');
const path = require('path');

const distDir = 'C:\\xampp\\htdocs\\AI_Project\\merokitab\\dist';
const port = 3000;

const server = http.createServer((req, res) => {
  let filePath = path.join(distDir, req.url === '/' ? 'index.html' : req.url);
  
  // Add .js extension if not present and file doesn't exist
  if (!fs.existsSync(filePath)) {
    filePath = filePath + '.js';
  }
  
  const ext = path.extname(filePath).toLowerCase();
  let contentType = 'text/html';
  
  switch (ext) {
    case '.js': contentType = 'application/javascript'; break;
    case '.css': contentType = 'text/css'; break;
    case '.json': contentType = 'application/json'; break;
    case '.png': contentType = 'image/png'; break;
    case '.jpg': contentType = 'image/jpeg'; break;
    case '.wav': contentType = 'audio/wav'; break;
    case '.mp4': contentType = 'video/mp4'; break;
    default: contentType = 'application/octet-stream';
  }
  
  fs.readFile(filePath, (err, content) => {
    if (err) {
      if (err.code === 'EISDIR') {
        res.writeHead(403);
        res.end('Forbidden');
      } else {
        res.writeHead(404);
        res.end('Not found');
      }
    } else {
      res.writeHead(200, { 'Content-Type': contentType });
      res.end(content, 'utf-8');
    }
  });
});

server.listen(port, () => {
  console.log(`Server running at http://localhost:${port}/`);
});