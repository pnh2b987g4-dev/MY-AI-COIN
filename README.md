# MY AI COIN

바이낸스 USDⓈ-M BTCUSDT 무기한 선물의 공개 1분봉·5분봉을 보여주는 한국어 읽기 전용 웹앱. 실거래, 매수·매도 신호, 로그인, API 키, 계좌 연결, 주문 기능은 없습니다.

- 브라우저가 바이낸스 공개 `/fapi/v1/klines`에서 가격과 거래대금을 가져옵니다. 활성 페이지에서 1분마다 조회하고, 진행 중인 봉을 제외합니다. 데이터가 지연되거나 연결에 실패하면 마지막 마감 시각과 함께 상태를 표시합니다. 누락된 봉을 가짜 데이터로 채우지 않습니다.
- 표시 화폐는 USDT입니다. 현물 가격/원화 가격이 아니며, 수익률 예측이나 계좌 잔액과 무관합니다.
- GitHub Pages: main 브랜치의 루트. 로컬 실행: `python3 -m http.server 8000`.
- 자동 검증: `node --test tests/*.test.mjs`.
- [바이낸스 선물 원본](https://www.binance.com/en/futures/BTCUSDT) · [공개 데이터 안내](https://github.com/binance/binance-public-data).
- 이전 분석 코드는 소스에만 보관되며 현재 공개 페이지에서 로드하지 않습니다.
