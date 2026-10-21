import zlib, struct

def make(size, path):
    blue, white = (37, 99, 235), (255, 255, 255)
    m = size / 5
    rows = []
    for y in range(size):
        row = bytearray([0])
        for x in range(size):
            page = 1.3 * m <= x <= size - 1.3 * m and m <= y <= size - m
            line = page and any(abs(y - (2 * m + k * 0.9 * m)) < size * 0.018 and 1.9 * m <= x <= size - 1.9 * m for k in range(4))
            row += bytes(blue if (line or not page) else white)
        rows.append(bytes(row))
    def chunk(t, d):
        return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xffffffff)
    png = (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 2, 0, 0, 0))
           + chunk(b"IDAT", zlib.compress(b"".join(rows), 9)) + chunk(b"IEND", b""))
    open(path, "wb").write(png)

make(192, "web/icon-192.png")
make(512, "web/icon-512.png")
print("Icons created")
