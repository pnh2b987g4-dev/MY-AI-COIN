#!/usr/bin/env python3
"""Collect headline metadata only from selected publishers' public RSS feeds."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
import argparse
import html
import json
from pathlib import Path
import re
import sys
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit
from urllib.request import Request, urlopen
from xml.etree import ElementTree as ET

# DL News explicitly permits noncommercial RSS reuse with clear attribution
# (https://www.dlnews.com/rss/); SEC and Fed links are their own agency notices.
SOURCES = {
    'DL News': ('https://www.dlnews.com/arc/outboundfeeds/rss/', {'dlnews.com', 'www.dlnews.com'}),
    'U.S. SEC': ('https://www.sec.gov/news/pressreleases.rss', {'sec.gov', 'www.sec.gov'}),
    'Federal Reserve Board': ('https://www.federalreserve.gov/feeds/press_monetary.xml',
                              {'federalreserve.gov', 'www.federalreserve.gov'}),
}
MAX_BYTES = 3_000_000
KEEP_DAYS = 30


def stamp(dt):
    return dt.astimezone(timezone.utc).replace(microsecond=0).isoformat().replace('+00:00', 'Z')


def valid_url(link, hosts):
    try:
        url = urlsplit(link)
        if (url.scheme != 'https' or url.hostname not in hosts or
                url.username is not None or url.password is not None or
                url.port not in (None, 443) or not url.path or url.path == '/'):
            return None
        args = [(k, v) for k, v in parse_qsl(url.query, max_num_fields=100)
                if not k.lower().startswith('utm_')]
        return urlunsplit(('https', url.hostname, url.path, urlencode(args), ''))
    except ValueError:
        return None


def normalized(raw, size):
    return ' '.join(html.unescape(raw or '').split())[:size]


def parse_feed(body, publisher, hosts, now):
    if re.search(br'<!\s*(?:DOCTYPE|ENTITY)', body, flags=re.I):
        raise ValueError('Unexpected XML document type or entity')
    root = ET.fromstring(body)
    channel = root.find('./channel')
    if channel is None:
        raise ValueError('No RSS channel')
    rows = []
    for item in channel.findall('item')[:150]:
        title = normalized(item.findtext('title'), 250)
        link = valid_url((item.findtext('link') or '').strip(), hosts)
        try:
            published = parsedate_to_datetime(item.findtext('pubDate') or '')
        except (TypeError, ValueError):
            continue
        if publisher == 'U.S. SEC' and not re.search(r'crypto|digital asset|stablecoin|blockchain|tokenization|bitcoin|ethereum', title, flags=re.I):
            continue
        if not title or not link or published.tzinfo is None:
            continue
        if published < now-timedelta(days=KEEP_DAYS) or published > now+timedelta(minutes=5):
            continue
        tags = [normalized(el.text, 50) for el in item.findall('category')[:12]]
        rows.append({'title': title, 'source': publisher, 'url': link, 'publishedAt': stamp(published),
                     'tags': list(dict.fromkeys(filter(None, tags)))})
    return rows


def collect(publisher, source, now):
    url, hosts = source
    try:
        req = Request(url, headers={'User-Agent': 'MY-AI-COIN RSS Headlines/1.0',
                                    'Accept': 'application/rss+xml, application/xml, text/xml'})
        with urlopen(req, timeout=12) as response:
            final = urlsplit(response.geturl())
            if final.scheme != 'https' or final.hostname not in hosts:
                raise ValueError('Unexpected feed redirect')
            body = response.read(MAX_BYTES+1)
        if len(body) > MAX_BYTES:
            raise ValueError('Feed exceeds size cap')
        return publisher, parse_feed(body, publisher, hosts, now), None
    except (OSError, RuntimeError, ValueError, ET.ParseError) as e:
        return publisher, [], type(e).__name__


def make_cache(collected, previous, now):
    prior_sources = previous.get('sources', {}) if isinstance(previous, dict) else {}
    prior_articles = previous.get('articles', []) if isinstance(previous, dict) else []
    cutoff = stamp(now-timedelta(days=KEEP_DAYS))
    sources, articles = {}, []
    for pub, rows, error in collected:
        old = [row for row in prior_articles if row.get('source') == pub and row.get('publishedAt', '') >= cutoff]
        if error:
            sources[pub] = {'status': 'cached' if old else 'unavailable',
                            'lastSuccess': prior_sources.get(pub, {}).get('lastSuccess'),
                            'count': len(old)}
        else:
            sources[pub] = {'status': 'ok', 'lastSuccess': stamp(now), 'count': len(rows)}
        articles.extend(rows+old)
    articles.sort(key=lambda x: x['publishedAt'], reverse=True)
    urls = set()
    out = []
    for row in articles:
        if row['url'] not in urls:
            urls.add(row['url'])
            out.append(row)
    return {'schema': 1, 'checkedAt': stamp(now), 'sources': sources, 'articles': out[:180]}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', default='data/public-news.json', type=Path)
    parser.add_argument('--strict', action='store_true', help='Fail when all providers fail; keep existing output')
    args = parser.parse_args()
    path = args.output
    try:
        previous = json.loads(path.read_text(encoding='utf-8'))
    except (OSError, ValueError):
        previous = {}
    now = datetime.now(timezone.utc)
    with ThreadPoolExecutor(max_workers=len(SOURCES)) as executor:
        results = list(executor.map(lambda pair: collect(pair[0], pair[1], now), SOURCES.items()))
    for pub, rows, err in results:
        print(f'{pub}: {err or f"{len(rows)} headlines"}', file=sys.stderr)
    if all(error for _, _, error in results) and (args.strict or not previous):
        raise SystemExit('All public RSS sources unavailable')
    cache = make_cache(results, previous, now)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name+'.new')
    tmp.write_text(json.dumps(cache, ensure_ascii=False, indent=2)+'\n', encoding='utf-8')
    tmp.replace(path)
    print(f'Cached {len(cache["articles"])} verified headline records; downloads attempted at {cache["checkedAt"]}')


if __name__ == '__main__':
    main()
