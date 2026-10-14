# 입력 번역 1.0.25 검수 기록

검수일: 2026-10-14 (한국 시간)
기준 main: `f08756624bdadb5184eeedc665513667363a692b` (1.0.24).

## 변경과 연동 계약

`index.js`, `manifest.json`, README, 변경·검수 문서와 외부 인터페이스 테스트만 추가·수정했다.
일반 채팅 전송 경로와 기존 프롬프트 내용, entry/guard/loader 요청 래퍼는 보존했다.

외부 호출 계약:

```js
const api = window.inputTranslator;
if (api?.version !== 1) throw new Error('Translation API unavailable');
const english = await api.translate(sourceString, { signal: abortController.signal });
```

- 정상 결과: 후처리된 영어 문자열. 실패·취소·60초 초과·채팅 전환·빈 결과·비문자열·한글 잔존·명령 형태는 reject.
- 기존 선택 프로필, 번역 설정과 참고 대화를 사용하고 생성 프리셋·Instruct는 제외한다.
- 기존 요청 래퍼가 제공하는 최대 토큰·Thinking·usage·nuance 처리를 동일하게 거친다.
- 외부 요청의 컨트롤러는 별도이며 일반 채팅 입력창·undo·UI 상태·자동 전송 잠금을 변경하지 않는다.
- 설정 스키마 변경이나 migration은 없다.

## 실행한 검증

- 모든 JS 파일 `node --check`, 테스트 문법, manifest JSON 및 로딩 체인 파일 경로 검사, diff 공백 검사.
- `node --test tests/*.test.cjs`: **30/30 통과** (기존 19, 외부 11).
- 일반 채팅 버튼·Enter·반복·Ctrl/Shift+Enter·IME·설정 OFF·영어·슬래시·수동 번역·실패·취소·입력/채팅 변경·되돌리기 상태 보존.
- 외부 API 설정·참고 대화·후처리·profile override, 원문 `$&` 보존, 결과 검증, 프로필 없음, API 실패, 시간 초과와 무시된 abort의 늦은 응답 차단.
- 타이머·이벤트 정리, 채팅 왕복 전환, 외부 요청과 기존 수동 상태의 분리.
- OOC_CHAT 통합 포함 **53/53 통과**.
- 실제 Chrome의 모의 호스트에서 `entry → guard → loader → index` 전체 모듈 실행, 설정한 출력 토큰 수 및 nuance/profile 처리가 외부 번역에도 적용되는 것을 확인.
- 설치 파일(entry/guard/loader/index/CSS/manifest)·문서·테스트 보존, 임시 파일·스크린샷·인증정보 제외 확인.

## 미검증과 배포 상태

실제 SillyTavern 서버와 외부 모델 API를 연결하지 않았으며 실제 번역 품질은 미검증이다.
모의 호스트 테스트를 실제 모델 검증이라고 표시하지 않는다.
이번 버전은 자동 테스트와 브라우저 모의 검수를 통과한 뒤 사용자의 요청에 따라 main에 반영한다. 실제 모델 연결 미검증 상태는 그대로 기록한다. 실제 연결 프로필에서 일반 수동/자동 번역과 OOC 입력 번역의 실사용 확인이 필요하다.

되돌리기: 이전 버전으로 체크아웃하면 기존 저장 설정을 그대로 사용한다. 외부 API를 제거하면 연동 호출자는 한글 전송을 중단하고 원문을 보존한다.
