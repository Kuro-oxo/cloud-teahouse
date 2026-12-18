"""Build room WebPs from PNG masters; requires Pillow with WebP enabled.

Run `python script/compress-rooms.py` from the distribution repo. By default
reads PNGs in rooms/. Optionally pass the master folder and then individual PNG
filenames to build only those rooms (creating entries for new PNGs).
Only updates selected room entries in manifest.json; legacy PNG URLs remain intact.
"""
from pathlib import Path
import json
import sys

from PIL import Image, features

ROOT = Path(__file__).resolve().parent.parent
ROOMS = ROOT / 'rooms'
MASTER = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else ROOMS
MANIFEST = ROOT / 'manifest.json'


def save_webp(image, path, quality):
    options = {'quality': quality, 'method': 6}
    if image.info.get('icc_profile'):
        options['icc_profile'] = image.info['icc_profile']
    image.save(path, 'WEBP', **options)
    with Image.open(path) as result:
        result.load()
        assert result.format == 'WEBP' and result.size == image.size, path


def main():
    if not features.check('webp'):
        raise RuntimeError('Pillow needs WebP encoding support')
    data = json.loads(MANIFEST.read_text(encoding='utf-8'))
    entries = [x for x in data['assets'] if x['path'].startswith('rooms/')]
    requested = list(dict.fromkeys(sys.argv[2:]))
    if requested:
        by_source = {entry['source']: entry for entry in entries}
        entries = []
        for source in requested:
            if Path(source).name != source or Path(source).suffix.lower() != '.png':
                raise ValueError(f'Expected a room PNG filename, got {source}')
            entry = by_source.get(source)
            if entry is None:
                entry = {'path': '', 'source': source}
                data['assets'].append(entry)
            entries.append(entry)
    if not entries:
        raise ValueError('No room entries in the manifest')
    png_total = full_total = mobile_total = 0
    for entry in entries:
        original = MASTER / entry['source']
        output = ROOMS / f'{original.stem}.webp'
        mobile = ROOMS / 'mobile' / output.name
        mobile.parent.mkdir(exist_ok=True)
        with Image.open(original) as im:
            rgb = im.convert('RGB')
            save_webp(rgb, output, 96)
            rgb.thumbnail((1440, 900), Image.Resampling.LANCZOS)
            save_webp(rgb, mobile, 94)
            entry.update(path=output.relative_to(ROOT).as_posix(), format='webp', size=output.stat().st_size,
                         w=im.width, h=im.height, mobilePath=mobile.relative_to(ROOT).as_posix(),
                         mobileSize=mobile.stat().st_size, mobileW=rgb.width, mobileH=rgb.height)
        png_total += original.stat().st_size
        full_total += entry['size']
        mobile_total += entry['mobileSize']
        print(f"{original.stem}: {original.stat().st_size // 1024} -> {entry['size'] // 1024} / {entry['mobileSize'] // 1024} KiB")
    MANIFEST.write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(f'Total: {png_total / 2**20:.2f} -> {full_total / 2**20:.2f} / {mobile_total / 2**20:.2f} MiB')


if __name__ == '__main__':
    main()
