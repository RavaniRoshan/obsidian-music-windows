"""Starts a local HTTP server for website/ on a free port and runs tests/site/test_site.py against it.

Usage: npm run test:site   (or: python tests/site/run_site_test.py)
"""
import http.server
import os
import socketserver
import sys
import threading

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
WEBSITE_DIR = os.path.join(ROOT, 'website')


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=WEBSITE_DIR, **kwargs)

    def log_message(self, format, *args):
        pass


class ReusableTCPServer(socketserver.ThreadingTCPServer):
    allow_reuse_address = True
    daemon_threads = True


def main():
    with ReusableTCPServer(('127.0.0.1', 0), QuietHandler) as httpd:
        port = httpd.server_address[1]
        thread = threading.Thread(target=httpd.serve_forever, daemon=True)
        thread.start()
        os.environ['SITE_URL'] = f'http://127.0.0.1:{port}/'
        print(f'Serving website/ at {os.environ["SITE_URL"]}')
        sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
        import test_site
        try:
            test_site.main()
        finally:
            httpd.shutdown()


if __name__ == '__main__':
    main()
