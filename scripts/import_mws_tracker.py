#!/usr/bin/env python3
"""MWS Tracker roster importer. Safe preview by default; no third-party deps."""
import argparse
import datetime as dt
import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request

ALLIANCE_ID = 67109523
EXPECTED_SERVER = 324
MIN_MEMBERS = 50
API_URL = f'https://api.lastasylumtracker.com/v1/alliances/{ALLIANCE_ID}'


def fail(message):
    raise SystemExit('ERROR: ' + message)


def request_json(req):
    try:
        with urllib.request.urlopen(req, timeout=40) as res:
            return json.load(res)
    except urllib.error.HTTPError as error:
        # Do not log request headers, tokens or response bodies.
        fail('HTTP request failed (' + str(error.code) + '). See provider status and secrets.')
    except (urllib.error.URLError, TimeoutError, ValueError):
        fail('Could not fetch/parse remote API response.')


def transform(payload):
    if not isinstance(payload, dict):
        fail('Tracker response must be a JSON object.')
    sid = str(payload.get('sid', '')).strip()
    if sid != str(EXPECTED_SERVER):
        fail(f'Wrong server; expected {EXPECTED_SERVER}, received {sid or "missing"}.')
    members = payload.get('members')
    if not isinstance(members, list) or not MIN_MEMBERS <= len(members) <= 150:
        fail('Unexpected roster length (expected 50–150). No changes made.')
    rows = []
    seen = set()
    for member in members:
        if not isinstance(member, dict):
            fail('Malformed member row.')
        uid = str(member.get('uid') or '').strip()
        name = member.get('nick_name')
        power = member.get('power')
        if not uid.isdigit() or not isinstance(name, str) or not 1 <= len(name.strip()) <= 60:
            fail('Missing or invalid player UID/name. No changes made.')
        if not isinstance(power, int) or isinstance(power, bool) or power < 0 or power > 10**13:
            fail('Missing or invalid member Might. No changes made.')
        if uid in seen:
            fail('Duplicate player UID. No changes made.')
        seen.add(uid)
        rows.append({'player_key': 'tracker:' + uid, 'player_name': name.strip(), 'might': power,
                     'updated_at': dt.datetime.now(dt.timezone.utc).isoformat()})
    return rows


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--apply', action='store_true', help='Write previewed data into Supabase.')
    args = parser.parse_args()
    tracker_key = os.getenv('LAST_ASYLUM_API_KEY', '').strip()
    if not tracker_key:
        fail('Missing GitHub secret LAST_ASYLUM_API_KEY.')
    req = urllib.request.Request(API_URL, headers={
        'Authorization': 'Bearer ' + tracker_key,
        'User-Agent': 'MWS-Private-Dashboard-Sync/1.0 (GitHub Actions)',
        'Accept': 'application/json',
    })
    payload = request_json(req)
    rows = transform(payload)
    might = sum(r['might'] for r in rows)
    print('Tracker alliance ID:', ALLIANCE_ID)
    print('Server:', EXPECTED_SERVER)
    print('Valid roster entries:', len(rows))
    print('Combined Might:', f'{might:,}')
    print('Tracker cached:', payload.get('cached'))
    print('Age in seconds:', payload.get('age_seconds'))
    print('Sync fields: stable uid (tracker:...), player name, Might, timestamp.')
    print('Sanctuary Level: unchanged; verify meaning of lv/level separately.')
    print('No rows are deleted or archived. Existing manually entered rows remain.')
    if not args.apply:
        print('PREVIEW ONLY: no Supabase data was changed.')
        return
    url = os.getenv('SUPABASE_URL', '').rstrip('/')
    key = os.getenv('SUPABASE_SECRET_KEY', '').strip()
    if not url.startswith('https://') or not key.startswith('sb_secret_'):
        fail('Apply requires SUPABASE_URL (https://...) and SUPABASE_SECRET_KEY (sb_secret_...).')
    if urllib.parse.urlparse(url).hostname != 'uzwhvwsregedofortibp.supabase.co':
        fail('Wrong Supabase project URL; import stopped.')
    target = url + '/rest/v1/member_stats?on_conflict=player_key'
    data = json.dumps(rows, ensure_ascii=False).encode('utf-8')
    write_req = urllib.request.Request(target, data=data, method='POST', headers={
        'apikey': key, 'Content-Type': 'application/json',
        'Prefer': 'resolution=merge-duplicates,return=minimal',
        'User-Agent': 'MWS-Private-Dashboard-Sync/1.0 (GitHub Actions)',
    })
    try:
        with urllib.request.urlopen(write_req, timeout=50) as result:
            if result.status not in (200, 201, 204):
                fail('Unexpected Supabase write status: ' + str(result.status))
    except urllib.error.HTTPError as error:
        fail('Supabase import failed (HTTP ' + str(error.code) + '). Check secret and schema. No automatic retry.')
    except (urllib.error.URLError, TimeoutError):
        fail('Supabase connection failed. Check whether a write happened before retrying.')
    print('IMPORT COMPLETE: upserted', len(rows), 'rows by stable Tracker UID.')


if __name__ == '__main__':
    main()
