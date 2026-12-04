"""Import the approved APT workbook into a versioned server-only snapshot (stdlib only)."""
import argparse
import datetime as dt
import hashlib
import ipaddress
import json
import re
import zipfile
from pathlib import Path
from xml.etree import ElementTree as ET

SHEETS = {
    'Earth Estries (aka Salt Typhoon': ('earth-estries', 'Earth Estries'),
    'Amaranth-Dragon (aka APT41 ecos': ('amaranth-dragon', 'Amaranth-Dragon'),
    'TGR-STA-1030 (aka UNC6619)': ('tgr-sta-1030', 'TGR-STA-1030'),
    'Earth Lamia (China-nexus)': ('earth-lamia', 'Earth Lamia'),
    'SideWinder (aka APT-C-17)': ('sidewinder', 'SideWinder'),
}
NS = {'s': 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}

def import_workbook(source: Path):
    if source.stat().st_size > 10_000_000:
        raise ValueError('Workbook exceeds 10 MB')
    records, quarantine = [], []
    with zipfile.ZipFile(source) as archive:
        if sum(i.file_size for i in archive.infolist()) > 50_000_000:
            raise ValueError('Expanded workbook exceeds 50 MB')
        strings = [''.join(t.text or '' for t in el.iter('{'+NS['s']+'}t'))
                   for el in ET.fromstring(archive.read('xl/sharedStrings.xml'))]
        relations = {r.attrib['Id']: r.attrib['Target'] for r in ET.fromstring(archive.read('xl/_rels/workbook.xml.rels'))}
        found = set()
        for sheet in ET.fromstring(archive.read('xl/workbook.xml')).find('s:sheets', NS):
            name = sheet.get('name')
            if name not in SHEETS:
                continue
            found.add(name)
            target = relations[sheet.attrib['{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id']]
            path = target.lstrip('/') if target.startswith('/') else 'xl/'+target
            for row in ET.fromstring(archive.read(path)).findall('s:sheetData/s:row', NS):
                if int(row.get('r')) == 1:
                    continue
                cells = {}
                for cell in row:
                    col = re.sub(r'\d', '', cell.get('r'))
                    if col not in ('A', 'B'):
                        continue
                    if cell.find('s:f', NS) is not None:
                        raise ValueError(f'Formula in source indicator: {name}!{cell.get("r")}')
                    value = cell.find('s:v', NS)
                    if cell.get('t') == 's' and value is not None:
                        cells[col] = strings[int(value.text)]
                    elif cell.get('t') == 'inlineStr':
                        cells[col] = ''.join(t.text or '' for t in cell.findall('.//s:t', NS))
                    elif value is not None:
                        raise ValueError(f'Indicator/type must be text: {name}!{cell.get("r")}')
                raw = cells.get('B', '').strip()
                if not raw:
                    continue
                declared = cells.get('A', '').strip().lower()
                value = raw.replace('[.]', '.').replace('(.)', '.')
                record = {'actorId': SHEETS[name][0], 'actorName': SHEETS[name][1],
                          'actorLabel': name, 'raw': raw, 'sheet': name, 'cell': 'B'+row.get('r'),
                          'declaredType': cells.get('A', '')}
                reason = None
                if 'hash' in declared or declared.startswith('sha'):
                    kind = 'hash'
                    lengths = {'sha-256': 64, 'sha-1': 40, 'md5': 32}
                    if not re.fullmatch('[a-fA-F0-9]+', value) or len(value) not in (32, 40, 64) or (declared in lengths and len(value) != lengths[declared]):
                        reason = 'Panjang atau format hash tidak sesuai jenis yang dinyatakan.'
                elif declared.startswith('ip'):
                    kind = 'ip'
                    try:
                        ipaddress.ip_address(value)
                    except ValueError:
                        reason = 'Alamat IP tidak valid.'
                elif declared == 'url':
                    kind = 'url'
                    if '/' not in value or len(value) > 2048 or re.search(r'[\s\\\x00-\x1f]', value):
                        reason = 'URL tidak valid.'
                elif declared.startswith('domain'):
                    kind = 'domain'
                    if not re.fullmatch(r'(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z]{2,63}', value):
                        reason = 'Domain tidak valid.'
                else:
                    kind, reason = 'invalid', 'Jenis indikator belum didukung.'
                if reason:
                    quarantine.append({**record, 'reason': reason})
                else:
                    records.append({**record, 'kind': kind})
        if found != set(SHEETS):
            raise ValueError(f'Missing actor sheets: {set(SHEETS)-found}')
    return {'schemaVersion': 1, 'sourceName': source.name,
            'sourceSha256': hashlib.sha256(source.read_bytes()).hexdigest(),
            'importedAt': dt.datetime.now(dt.timezone.utc).isoformat(),
            'observedAt': None, 'records': records, 'quarantine': quarantine}

if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('workbook', type=Path)
    parser.add_argument('--output', type=Path, default=Path(__file__).resolve().parents[1]/'src/features/apt-hunting/apt-mapping.json')
    args = parser.parse_args()
    snapshot = import_workbook(args.workbook)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    temporary = args.output.with_suffix('.tmp')
    temporary.write_text(json.dumps(snapshot, ensure_ascii=False, indent=2)+'\n', encoding='utf-8')
    temporary.replace(args.output)
    print(json.dumps({'acceptedRows': len(snapshot['records']), 'quarantinedRows': len(snapshot['quarantine']), 'sourceSha256': snapshot['sourceSha256']}))
