#!/usr/bin/env python3
"""
create_icon.py — 生成应用图标
用法: python create_icon.py
"""
import os, struct, zlib, sys

def make_simple_icon():
    script_dir = os.path.dirname(os.path.abspath(__file__))
    assets_dir = os.path.join(script_dir, 'assets')
    os.makedirs(assets_dir, exist_ok=True)
    
    size = 32
    pixels = []
    for y in range(size):
        row = []
        for x in range(size):
            if x < 2 or x >= size-2 or y < 2 or y >= size-2:
                row.append((139, 90, 43, 255))
            elif x < 6:
                row.append((160, 100, 50, 255))
            elif 8 <= y <= 10 or 14 <= y <= 16 or 20 <= y <= 22:
                row.append((200, 168, 130, 255))
            else:
                row.append((245, 235, 220, 255))
        pixels.append(row)
    
    def write_png(filepath, pxs):
        h = len(pxs); w = len(pxs[0])
        def chunk(name, data):
            c = struct.pack('>I', len(data)) + name + data
            return c + struct.pack('>I', zlib.crc32(name + data) & 0xffffffff)
        raw = b''
        for row in pxs:
            raw += b'\x00'
            for px in row: raw += bytes(px)
        compressed = zlib.compress(raw, 9)
        ihdr = struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0)
        png = b'\x89PNG\r\n\x1a\n'
        png += chunk(b'IHDR', ihdr)
        png += chunk(b'IDAT', compressed)
        png += chunk(b'IEND', b'')
        with open(filepath, 'wb') as f: f.write(png)
    
    png_path = os.path.join(assets_dir, 'icon.png')
    write_png(png_path, pixels)
    print(f"Created {png_path}")
    
    def scale_pixels(pxs, new_size):
        h = len(pxs); w = len(pxs[0])
        return [[pxs[y * h // new_size][x * w // new_size]
                 for x in range(new_size)] for y in range(new_size)]
    
    def pixels_to_bmp_data(pxs):
        h = len(pxs); w = len(pxs[0])
        header = struct.pack('<IiiHHIIiiII', 40, w, h*2, 1, 32, 0, 0, 0, 0, 0, 0)
        pixel_data = b''
        for row in reversed(pxs):
            for r,g,b,a in row: pixel_data += bytes([b,g,r,a])
        and_mask = b'\x00' * (((w+31)//32)*4*h)
        return header + pixel_data + and_mask
    
    sizes = [16, 32]
    ico_images = [(sz, pixels_to_bmp_data(scale_pixels(pixels, sz))) for sz in sizes]
    
    num_images = len(ico_images)
    ico = struct.pack('<HHH', 0, 1, num_images)
    offset = 6 + num_images * 16
    for sz, bmp_data in ico_images:
        ico += struct.pack('<BBBBHHII', sz, sz, 0, 0, 1, 32, len(bmp_data), offset)
        offset += len(bmp_data)
    for _, bmp_data in ico_images: ico += bmp_data
    
    ico_path = os.path.join(assets_dir, 'icon.ico')
    with open(ico_path, 'wb') as f: f.write(ico)
    print(f"Created {ico_path}")

if __name__ == '__main__':
    make_simple_icon()
