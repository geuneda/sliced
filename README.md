# Sprite Slicer

브라우저에서 스프라이트 시트를 슬라이스하고 결과를 Unity로 가져가는 웹 도구입니다.
빌드 단계 없이 바닐라 JS(ES Modules)로 동작하며, 정적 호스팅(Vercel 등)에 바로 배포할 수 있습니다.

## 용도

- 스프라이트 시트 이미지에서 개별 스프라이트 영역(Rect)을 자동 또는 그리드로 추출
- 캔버스에서 영역을 직접 이동/리사이즈/추가/삭제하며 미세 조정
- 9-슬라이스 보더(left/right/top/bottom)를 자동 감지하고 늘림 미리보기로 확인
- 결과를 JSON, Unity 에디터 스크립트(.cs), 개별 PNG(zip)로 내보내기

## 실행

정적 서버로 루트를 서빙하면 됩니다. ES Module을 사용하므로 `file://`로는 열 수 없습니다.

```bash
npx serve .
# 또는
python3 -m http.server 8000
```

브라우저에서 `http://localhost:8000` (또는 서버가 안내하는 주소)을 엽니다.

## 사용법

1. 이미지 넣기 — 좌측의 "이미지 파일 선택" 버튼, 캔버스로 드래그앤드롭, 또는 Ctrl+V / Cmd+V 붙여넣기
2. 슬라이스 실행
   - 자동 (알파): 투명하지 않은 픽셀 덩어리를 찾아 영역 생성. 알파 임계값, 최소 크기, 병합 거리, 패딩 조절 가능
   - 그리드: 셀 크기 또는 셀 개수 기준으로 균일 분할. 오프셋/간격/빈 셀 제외 지원
3. 캔버스에서 미세 조정
   - 클릭: 선택 / 내부 드래그: 이동 / 8개 핸들: 리사이즈
   - 빈 곳 드래그: 새 영역 생성 / Delete 또는 Backspace: 선택 삭제
   - 휠: 커서 기준 줌 / Space+드래그 또는 휠버튼 드래그: 화면 이동
   - 우측 목록에서 이름 더블클릭으로 이름 변경
4. 내보내기 — 텍스처 이름, Pixels Per Unit, Pivot을 설정한 뒤 원하는 형식으로 내보내기

## 9-슬라이스 모드

UI 프레임처럼 늘려 쓰는 단일 스프라이트의 보더(Border)를 편집하는 모드입니다.

1. 이미지를 불러오고 슬라이스 모드에서 "9-슬라이스" 탭을 선택합니다.
   이미지 로드 시 보더가 자동 감지되어 초기값으로 채워집니다.
2. 보더 조정
   - 숫자 입력: 보더 왼쪽/오른쪽/위/아래 값을 직접 입력 (픽셀, 정수)
   - 캔버스: 점선 가이드선을 드래그해 이동 (교차 지점은 두 축 동시 이동)
   - "자동 감지" 버튼: 감지 허용 오차(채널당 색 차이)를 바꿔 다시 감지
   - 제약 `left + right < 너비`, `top + bottom < 높이`는 자동으로 클램프됩니다
3. 미리보기 — 미리보기 너비/높이 슬라이더로 9-슬라이스 늘림 결과를 우측 미리보기에서 확인
4. 내보내기
   - JSON: 보더 값과 Unity `spriteBorder`용 Vector4(x=left, y=bottom, z=right, w=top) 포함
   - Unity 에디터 스크립트(.cs): `SpriteSlicerApplyNineSlice.cs`를 `Assets/Editor/`에 넣고
     대상 텍스처를 선택한 뒤 `Tools > Sprite Slicer > Apply 9-Slice Border` 실행.
     Sprite(Single) 모드를 유지한 채 `TextureImporter.spriteBorder`를 적용합니다
   - 개별 PNG 내보내기는 9-슬라이스 모드에서 비활성화됩니다

Unity Sprite Editor의 Border 필드 L/B/R/T에 우측 "선택 정보" 패널의 값을 그대로 입력해도 됩니다.

## Unity 적용 방법

1. "Unity 에디터 스크립트 (.cs)" 버튼으로 `SpriteSlicerApplySlices.cs`를 내려받습니다.
2. 파일을 Unity 프로젝트의 `Assets/Editor/` 폴더에 넣습니다.
3. Project 창에서 대상 텍스처를 선택합니다.
4. 메뉴에서 `Tools > Sprite Slicer > Apply Slices`를 실행합니다.

스크립트가 TextureImporter를 Sprite(Multiple)로 전환하고 슬라이스를 적용합니다.

요구사항: Unity 2021.2 이상, 2D Sprite 패키지(`com.unity.2d.sprite`).

좌표 변환: 이 도구의 편집 좌표는 좌상단 원점이지만, 내보내는 Unity Rect는
Unity Sprite Editor 기준인 좌하단 원점으로 변환되어 있습니다
(`y = imageHeight - rect.y - rect.h`). JSON에는 두 좌표계가 모두 포함됩니다.

## 프로젝트 구조

```
index.html        레이아웃 (좌: 설정, 중앙: 캔버스, 우: 목록/미리보기)
css/style.css     다크 테마 스타일
js/slicer.js      슬라이스 계산 (DOM 비의존, node에서도 동작)
js/nineslice.js   9-슬라이스 계산 (보더 감지/클램프/그리기, DOM 비의존)
js/editor.js      캔버스 편집기 (줌/팬/선택/이동/리사이즈/생성/삭제, 보더 편집)
js/exporter.js    JSON / C# 스크립트 / PNG 내보내기
js/app.js         전체 연결 (파일 로드, UI 이벤트, 상태 표시)
test/             node로 실행하는 테스트
```

## 테스트

```bash
node test/slicer.test.mjs
node test/exporter.test.mjs
node test/nineslice.test.mjs
```
