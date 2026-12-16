# MY AI COIN

바이낸스 공개 현물, USDⓈ-M 선물, COIN-M 선물에서 거래 중(`TRADING`)인 거래쌍 목록을 검색하고, 선택한 종목의 마감 1분·5분봉을 표시합니다. 옵션·별도 상품, 계좌·개인 거래내역, 매매 신호·주문 기능은 없습니다.

- 각 시장의 공개 `exchangeInfo`와 `klines`를 계정·API 키 없이 조회합니다.
- 활성 페이지에서 선택한 종목의 시세만 1분마다 갱신합니다. 누락/지연/갱신 실패는 구분하고 진행 중인 봉은 제외합니다. COIN-M의 거래량은 기초 코인 단위이며 다른 시장은 호가 자산 기준 거래대금입니다.
- GitHub Pages: main 루트. 로컬 실행: `python3 -m http.server 8000`. 검증: `node --test tests/*.test.mjs`.
- [공개 데이터 안내](https://github.com/binance/binance-public-data).
