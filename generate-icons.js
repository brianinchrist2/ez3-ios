const fs = require('fs');
const path = require('path');

// Minimal 32x32 PNG with a simple color (1x1 pixel expanded)
const createMinimalPNG = (color) => {
  // This is a minimal valid PNG structure (1x1 pixel)
  // PNG signature
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  
  // IHDR chunk (image header) - 32x32, 8-bit RGBA
  const width = Buffer.alloc(4);
  width.writeUInt32BE(32);
  const height = Buffer.alloc(4);
  height.writeUInt32BE(32);
  
  const ihdrData = Buffer.concat([
    width,
    height,
    Buffer.from([8, 6, 0, 0, 0]) // bit depth, color type, compression, filter, interlace
  ]);
  
  const crc32 = (buf) => {
    let crc = 0xffffffff;
    for (let i = 0; i < buf.length; i++) {
      crc = crc ^ buf[i];
      for (let j = 0; j < 8; j++) {
        crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
      }
    }
    return (crc ^ 0xffffffff) >>> 0;
  };
  
  const ihdrCrc = Buffer.alloc(4);
  ihdrCrc.writeUInt32BE(crc32(Buffer.concat([Buffer.from('IHDR'), ihdrData])));
  
  const ihdr = Buffer.concat([
    Buffer.alloc(4, 0),
    Buffer.from('IHDR'),
    ihdrData,
    ihdrCrc
  ]);
  ihdr.writeUInt32BE(13, 0);
  
  // IDAT chunk (image data) - simple solid color
  const [r, g, b] = color;
  const pixelData = [];
  for (let i = 0; i < 32; i++) {
    pixelData.push(0); // filter type none
    for (let j = 0; j < 32; j++) {
      pixelData.push(r, g, b, 255); // RGBA
    }
  }
  
  const zlib = require('zlib');
  const compressedData = require('zlib').deflateSync(Buffer.from(pixelData));
  
  const idatCrc = Buffer.alloc(4);
  idatCrc.writeUInt32BE(crc32(Buffer.concat([Buffer.from('IDAT'), compressedData])));
  
  const idat = Buffer.concat([
    Buffer.alloc(4),
    Buffer.from('IDAT'),
    compressedData,
    idatCrc
  ]);
  idat.writeUInt32BE(compressedData.length, 0);
  
  // IEND chunk
  const iendCrc = Buffer.alloc(4);
  iendCrc.writeUInt32BE(crc32(Buffer.from('IEND')));
  
  const iend = Buffer.concat([
    Buffer.from([0, 0, 0, 0]),
    Buffer.from('IEND'),
    iendCrc
  ]);
  
  return Buffer.concat([sig, ihdr, idat, iend]);
};

// Icon colors
const colors = {
  'home.png': [100, 100, 100],
  'home-active.png': [60, 197, 31],
  'board.png': [100, 100, 100],
  'board-active.png': [60, 197, 31],
  'team.png': [100, 100, 100],
  'team-active.png': [60, 197, 31],
  'league.png': [100, 100, 100],
  'league-active.png': [60, 197, 31],
  'settings.png': [100, 100, 100],
  'settings-active.png': [60, 197, 31]
};

const iconDir = path.join(__dirname, 'src', 'static', 'icons');

Object.entries(colors).forEach(([name, color]) => {
  const png = createMinimalPNG(color);
  const filePath = path.join(iconDir, name);
  fs.writeFileSync(filePath, png);
  console.log(`Created ${name}`);
});

console.log('All icons created successfully');
