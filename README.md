# MY AI COIN

업비트 원화마켓 6종(XRP·DOGE·ADA·LINK·XLM·AVAX) 전용 단타 분석 웹앱.
모의 진입/대기/추격 금지, 보유 시 손절/익절/시간 만료를 표시합니다.
투자 주문, 로그인, API 키, 계좌 조회, 백그라운드 자동 분석은 없습니다.

## 실행
- GitHub Pages: 저장소 Settings → Pages → Deploy from a branch → main → / (root).
- 로컬: 저장소에서 python3 -m http.server 8000 실행 후 http://localhost:8000.
- 테스트: node --test tests/*.test.mjs (Node 20+).

## 데이터와 판단
- 한 WebSocket에서 6종의 공개 체결가·호가·1분봉을 받습니다. REST로 1분봉 이력을 시차를 두고 보완합니다. 브라우저 제한상 여러 종목을 처음 켜면 시간이 걸립니다.
- 조회가 실패하거나 호가가 오래되면 새 진입·청산 판단을 보류합니다. 빈 봉을 만들지 않으며 연속된 1분봉만 3·5·15분봉으로 합칩니다. 실시간 연결이 막힌 환경에서는 REST 스냅샷과 차트를 순차적으로 표시하고, 매매 판단은 계속 보류합니다. 최신 데이터는 앱을 열어둘 때만 갱신됩니다.
- 3분봉 EMA12 방향 + 1분봉 최근 12봉 돌파. 가격 상한·손절·목표·근거·만료를 표시합니다. 호가·비용을 감안해 남는 수익이 부족하면 대기합니다. 후보가 생겨도 실제 체결·손익은 보장하지 않습니다.
- 보유 정보/비용 가정은 브라우저 안에만 저장됩니다. 수수료 기본값은 가정이며 사용자 거래소 수수료가 아닙니다.
- 모의 검증은 최근 최대 200개 마감 봉 중 뒤 40%에서만 집계하고, 먼저 마감된 봉만 신호에 사용합니다. 호가 기록 없는 다음 시가 추정이며, 같은 봉에서 손절·익절이 둘 다 닿으면 손절 우선입니다. 짧은 표본은 전략의 예측력이나 수익을 검증하지 못합니다.
- 1개당 10만 원 미만 필터는 미보유 상태의 새 진입에만 적용합니다. 보유 중에는 가격 제한과 무관하게 청산 조건을 확인합니다.
- 지금까지 합의한 통합 개발 프롬프트: [PROMPT.md](PROMPT.md).

[업비트 WebSocket](https://docs.upbit.com/kr/reference/websocket-guide) · [캔들](https://docs.upbit.com/kr/reference/list-candles-minutes) · [호가 단위](https://docs.upbit.com/kr/docs/krw-market-info) · [요청 제한](https://docs.upbit.com/kr/reference/rate-limits)
