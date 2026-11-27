# 🎤 모의 면접 연습실 (초안 v0.1)

학생이 3D 면접관과 실제처럼 면접을 보고, 녹화된 모습과 답변을 바탕으로 평가를 받는 웹 프로그램입니다.
**대입 · 공기업 · 고졸 취업** 면접을 지원합니다.

## 실행 방법 (내 컴퓨터에서 테스트)
1. [Node.js](https://nodejs.org) LTS 버전을 설치합니다. (한 번만)
2. 이 폴더의 `start.bat`을 더블클릭합니다. → 브라우저에서 `http://localhost:3000`이 열려요.
   - 또는 이 폴더에서 터미널을 열고 `npm start`
3. **크롬 브라우저**를 사용하세요. (음성 인식은 크롬에서 가장 잘 돼요)

### AI 모드 켜기 (선택)
`.env.example`을 복사해서 이름을 `.env`로 바꾸고 Anthropic API 키를 넣은 뒤 다시 실행하세요.

| | 오프라인 모드 (키 없음) | AI 모드 (키 있음) |
|---|---|---|
| 질문 | 질문 은행에서 고르고, 자료의 문장으로 간단한 질문 생성 | 지원처·자료에 맞춰 Claude가 질문 구성 |
| 꼬리질문 | 답변이 짧을 때 준비된 꼬리질문 | 답변 내용을 듣고 Claude가 생성 |
| 평가 | 답변 분량·수치 기반 기본 평가 | 평가 기준별로 답변 내용까지 평가 |

## 폴더 구조
```
index.html            화면 (설정 → 점검 → 면접 → 분석 → 리포트)
css/style.css
js/app.js             전체 진행
js/avatar.js          3D 면접관 (TalkingHead) + 목소리 + 입모양
js/korean-visemes.js  한글 → 입모양 변환
js/stt.js             음성 인식 (Web Speech API)
js/media.js           카메라·녹화·침묵 측정
js/vision.js          시선·표정·고개 움직임 (MediaPipe)
js/materials.js       학생 자료 읽기 (PDF·docx·txt)
js/analysis.js        말하기 수치, 기본 평가
js/report.js          결과 리포트
data/interviews/      면접 유형별 질문 은행·평가 기준 (JSON)
api/                  Claude 연동 (Vercel 서버리스 함수와 같은 형식)
server.js             로컬 테스트 서버
avatars/              3D 면접관 모델
vendor/               PDF·Word 읽기 라이브러리
```

## 질문 은행 고치기
`data/interviews/*.json`의 `questions`에 질문을 추가하거나 고치면 바로 반영돼요.
```json
{ "id": "p26", "category": "situation", "text": "질문 내용", "intent": "질문 의도",
  "points": ["좋은 답변의 핵심"], "followUps": ["꼬리질문"] }
```
`category`는 같은 파일의 `categories`에 있는 id를 써야 해요.

## 측정하는 것
- **말하기**: 말 속도(음절/분), 습관어(음·어 등), 첫마디까지 시간, 가장 긴 침묵
- **비언어**: 카메라 응시 비율, 미소 비율, 고개 흔들림, 눈 깜빡임
- **내용**: 질문 의도와 평가 기준에 따른 문항별 점수·피드백 (AI 모드)

## 알아둘 점
- 녹화 영상과 얼굴 분석은 브라우저 안에서만 처리되고 서버로 가지 않아요.
- 음성 인식(크롬)은 소리를 Google 서버로 보내 글자로 바꿔요. AI 모드에서는 답변 글자와 학생 자료가 Claude API로 전송돼요.
- 3D 모델과 라이브러리 일부는 인터넷(CDN)에서 불러오므로 인터넷 연결이 필요해요.

## 라이선스·출처
- 3D 면접관: [TalkingHead](https://github.com/met4citizen/TalkingHead) (MIT, Mika Suominen)
- 아바타 모델: TalkingHead 예제 모델 (Avaturn·AvatarSDK: 비상업적 사용, Brunette: CC BY-NC 4.0) → **학교 수업 등 비상업적 용도로만 사용**
- 얼굴 분석: MediaPipe (Apache 2.0) · PDF: pdf.js (Apache 2.0) · Word: mammoth.js (BSD)
