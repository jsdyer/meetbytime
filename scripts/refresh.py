#!/usr/bin/env python3
"""Prepare a compact Halifax Transit timetable without losing arrival or pickup rules."""
import csv
from datetime import datetime, timezone
from hashlib import sha256
import io
import json
from pathlib import Path
import tempfile
import urllib.request
import zipfile
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parents[1]
SOURCE = 'https://gtfs.halifax.ca/static/google_transit.zip'
ZONE = 'America/Halifax'
LIMIT = 25_000_000


def seconds(value):
    h, m, s = map(int, value.strip().split(':'))
    if not (0 <= h < 48 and 0 <= m < 60 and 0 <= s < 60):
        raise ValueError('Unsupported service time')
    return h * 3600 + m * 60 + s


def iso(value):
    return datetime.strptime(value, '%Y%m%d').date().isoformat()


def collect(raw):
    if len(raw) > LIMIT:
        raise ValueError('Archive exceeds size limit')
    archive = zipfile.ZipFile(io.BytesIO(raw))

    def rows(name):
        info = archive.getinfo(name + '.txt')
        if info.file_size > 90_000_000:
            raise ValueError('Table exceeds size limit')
        with io.TextIOWrapper(archive.open(info), encoding='utf-8-sig') as stream:
            yield from csv.DictReader(stream)

    if 'frequencies.txt' in archive.namelist():
        raise ValueError('Frequency service requires review')
    if {r['agency_timezone'] for r in rows('agency')} != {ZONE}:
        raise ValueError('Regional time zone changed')
    feed = next(rows('feed_info'))
    start, through = iso(feed['feed_start_date']), iso(feed['feed_end_date'])
    if through < start:
        raise ValueError('Invalid edition dates')
    stops = {}
    for row in rows('stops'):
        if row.get('location_type') not in ('0', '', None):
            continue
        if not (42 < float(row['stop_lat']) < 47 and -67 < float(row['stop_lon']) < -58):
            raise ValueError('Stop outside region')
        stops[row['stop_id']] = [row['stop_name'], row['parent_station']]
    routes = {r['route_id']: [r['route_short_name'], r['route_long_name'], int(r['route_type'])]
              for r in rows('routes')}
    days = ('sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday')
    services = {r['service_id']: [iso(r['start_date']), iso(r['end_date']),
                                  ''.join(r[k] for k in days), {}] for r in rows('calendar')}
    for r in rows('calendar_dates'):
        if r['exception_type'] not in ('1', '2'):
            raise ValueError('Unknown calendar exception')
        service = services.setdefault(r['service_id'], [start, through, '0000000', {}])
        service[3][iso(r['date'])] = int(r['exception_type'])
    records = {}
    for r in rows('trips'):
        if r['route_id'] not in routes or r['service_id'] not in services or r['trip_id'] in records:
            raise ValueError('Invalid trip reference')
        records[r['trip_id']] = [r['route_id'], r['service_id'], r['trip_headsign'], []]

    count = 0
    for r in rows('stop_times'):
        if r['stop_id'] not in stops or r['trip_id'] not in records:
            raise ValueError('Invalid trip or boarding stop')
        # Bit 0 prohibits ordinary boarding, bit 1 ordinary alighting, bit 2 marks estimated times.
        flags = int(bool(int(r.get('pickup_type') or 0))) + 2 * int(bool(int(r.get('drop_off_type') or 0)))
        if r.get('timepoint') == '0':
            flags |= 4
        records[r['trip_id']][-1].append((int(r['stop_sequence']), r['stop_id'],
                                           seconds(r['arrival_time']), seconds(r['departure_time']), flags))
        count += 1
    if not records or not count:
        raise ValueError('Empty timetable')

    # Many trips are exact time shifts of each other. Store relative seconds only once.
    patterns, indices, trips = [], {}, []
    for trip, (route, service, sign, calls) in records.items():
        if len(calls) < 2:
            raise ValueError('Trip has fewer than two calls')
        calls.sort()
        base = calls[0][2]
        last_seq = last_dept = -1
        entries = []
        for seq, stop, arrive, depart, flags in calls:
            if seq <= last_seq or arrive < last_dept or depart < arrive:
                raise ValueError('Disordered trip ' + trip)
            last_seq, last_dept = seq, depart
            entries.append((stop, arrive - base, depart - base, flags))
        key = tuple(entries)
        if key not in indices:
            indices[key] = len(patterns)
            patterns.append(entries)
        trips.append([trip, route, service, sign, base, indices[key]])
    timetable = dict(schema=1, source=SOURCE, edition=feed['feed_version'], sha256=sha256(raw).hexdigest(),
                     start=start, through=through, stops=stops, routes=routes, services=services,
                     patterns=patterns, trips=trips, stop_times=count)
    return timetable


def refresh(root=ROOT):
    request = urllib.request.Request(SOURCE, headers={'User-Agent': 'CoolCode MeetByTime (+https://coolcode.ca/meetbytime/)'})
    with urllib.request.urlopen(request, timeout=45) as response:
        raw = response.read(LIMIT + 1)
    data = collect(raw)
    stamp = datetime.now(timezone.utc)
    current = stamp.astimezone(ZoneInfo(ZONE)).date().isoformat()
    web = root / 'web'
    if not data['start'] <= current <= data['through']:
        raise ValueError('Feed does not cover today in Halifax')
    if len(data['stops']) < 1000 or len(data['trips']) < 1000 or data['stop_times'] < 100000:
        raise ValueError('Unexpectedly small regional feed')
    config = json.loads((web / 'config.json').read_text())
    for item in config['places']:
        if not (any(stop in data['stops'] for stop in item['walk']) or
                any(station and station == item.get('station') for _, station in data['stops'].values())):
            raise ValueError('Review walking links for ' + item['name'])
    status = {key: data[key] for key in ('start', 'through', 'edition', 'source', 'sha256', 'stop_times')}
    status.update({name: len(data[name]) for name in ('routes', 'stops', 'trips')})
    status['retrieved'] = stamp.isoformat(timespec='seconds').replace('+00:00', 'Z')
    with tempfile.TemporaryDirectory(dir=root) as tmp:
        schedule = Path(tmp) / 'schedule.json'
        metadata = Path(tmp) / 'status.json'
        schedule.write_text(json.dumps(data, separators=(',', ':')) + '\n')
        metadata.write_text(json.dumps(status, indent=2) + '\n')
        schedule.replace(web / schedule.name)
        metadata.replace(web / metadata.name)
    print(json.dumps(status, indent=2))


if __name__ == '__main__':
    refresh()
