from datetime import datetime, timezone, timedelta
import importlib.util
from pathlib import Path
import unittest

location = Path(__file__).resolve().parents[1] / 'scripts' / 'collect-news.py'
module_spec = importlib.util.spec_from_file_location('collect_news', location)
news = importlib.util.module_from_spec(module_spec)
module_spec.loader.exec_module(news)

NOW = datetime(2026, 12, 16, 4, 35, tzinfo=timezone.utc)

FEED = b'''<rss><channel>
  <item><title>BTC rises &amp; ETF flows</title><link>https://www.dlnews.com/markets/news?keep=1&amp;utm_campaign=rss</link><pubDate>Wed, 16 Dec 2026 04:30:00 GMT</pubDate><category> Bitcoin  </category><description>Huge body should not be collected.</description></item>
  <item><title>Bad host</title><link>https://dlnews.com.example/news</link><pubDate>Wed, 16 Dec 2026 04:30:00 GMT</pubDate></item>
  <item><title>Unknown time</title><link>https://www.dlnews.com/unknown</link></item>
  <item><title>Old</title><link>https://www.dlnews.com/old</link><pubDate>Sun, 15 Nov 2026 04:30:00 GMT</pubDate></item>
</channel></rss>'''


class CollectTests(unittest.TestCase):
    def test_real_format_headlines_metadata_only(self):
        rows = news.parse_feed(FEED, 'DL News', {'www.dlnews.com'}, NOW)
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0], {
            'title': 'BTC rises & ETF flows', 'source': 'DL News',
            'url': 'https://www.dlnews.com/markets/news?keep=1',
            'publishedAt': '2026-12-16T04:30:00Z', 'tags': ['Bitcoin'],
        })

    def test_unexpected_document_types_and_outlet_urls(self):
        with self.assertRaises(ValueError):
            news.parse_feed(b'<!DOCTYPE rss><rss><channel/></rss>', 'DL News', {'www.dlnews.com'}, NOW)
        self.assertIsNone(news.valid_url('https://user@www.dlnews.com/a', {'www.dlnews.com'}))
        self.assertIsNone(news.valid_url('http://www.dlnews.com/a', {'www.dlnews.com'}))

    def test_outage_preserves_nonexpired_but_does_not_claim_success(self):
        rows = news.parse_feed(FEED, 'DL News', {'www.dlnews.com'}, NOW)
        cache = news.make_cache([('DL News', rows, None)], {}, NOW)
        later = NOW+timedelta(hours=1)
        fallback = news.make_cache([('DL News', [], 'TimeoutError')], cache, later)
        self.assertEqual(fallback['sources']['DL News']['status'], 'cached')
        self.assertEqual(fallback['sources']['DL News']['lastSuccess'], cache['checkedAt'])
        self.assertEqual(fallback['articles'], rows)
        expired = news.make_cache([('DL News', [], 'TimeoutError')], cache, NOW+timedelta(days=31))
        self.assertEqual(expired['articles'], [])

    def test_merges_history_without_duplicates(self):
        rows = news.parse_feed(FEED, 'DL News', {'www.dlnews.com'}, NOW)
        cache = news.make_cache([('DL News', rows, None)], {}, NOW)
        new = news.make_cache([('DL News', rows, None)], cache, NOW+timedelta(minutes=1))
        self.assertEqual(len(new['articles']), 1)


if __name__ == '__main__':
    unittest.main()
