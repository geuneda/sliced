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
   - 미리보기 우하단의 파란 핸들을 드래그해 늘림 크기를 직접 조정할 수 있습니다
     (슬라이더 max를 넘는 크기도 핸들로는 가능, 슬라이더는 max에서 클램프 표시)
   - "미리보기 원본 크기로" 버튼: 늘림 크기를 이미지 원본 크기로 되돌립니다
   - "원본 비교" 체크: 미리보기에 [원본 | 늘림 결과]를 나란히 표시
4. Unity 화면 시뮬레이션 — UI Image(Sliced)가 화면에 그리는 보더 두께를 미리 확인합니다
   - 공식: `screenBorder = border_px * canvasRefPPU / (spritePPU * multiplier)`
     - `spritePPU`: 공통 설정의 Pixels Per Unit (TextureImporter)
     - `multiplier`: Image 컴포넌트의 Pixels Per Unit Multiplier (슬라이더/숫자 입력 동기화)
     - `canvasRefPPU`: Canvas Scaler의 Reference Pixels Per Unit (기본 100)
   - 기본값(100 / 100 / 1)이면 borderScale 1.0으로 기존 미리보기와 동일하며,
     multiplier를 올리면 보더가 얇아집니다
   - "화면 보더 L 27 → 13.5px" 형식으로 4방향 결과와 borderScale이 표시됩니다
   - "중앙 채우기 (Fill Center)" 해제 시 Image의 Fill Center off처럼 중앙을 그리지 않습니다
5. 내보내기
   - JSON: 보더 값과 Unity `spriteBorder`용 Vector4(x=left, y=bottom, z=right, w=top),
     그리고 `unityImage`(pixelsPerUnit / pixelsPerUnitMultiplier / canvasReferencePPU) 포함
   - Unity 에디터 스크립트(.cs): `SpriteSlicerApplyNineSlice.cs`를 `Assets/Editor/`에 넣고
     대상 텍스처를 선택한 뒤 `Tools > Sprite Slicer > Apply 9-Slice Border` 실행.
     Sprite(Single) 모드를 유지한 채 `TextureImporter.spriteBorder`를 적용하며,
     사용법 주석에 현재 Pixels Per Unit Multiplier 설정 안내가 포함됩니다
   - 개별 PNG 내보내기는 9-슬라이스 모드에서 비활성화됩니다

Unity Sprite Editor의 Border 필드 L/B/R/T에 우측 "선택 정보" 패널의 값을 그대로 입력해도 됩니다.

## 다운스케일 워크플로우 (9-슬라이스 + 메모리 절감)

아트가 준 큰 통배경(예: 1024x1024)을 작은 텍스처(예: 256x256)로 축소하고,
Unity에서 Pixels Per Unit Multiplier로 원본과 동일하게 보이게 하는 워크플로우입니다.
텍스처 메모리는 축소비의 제곱만큼 줄어듭니다 (1/4 축소 = 메모리 1/16, 93.8% 절감).

1. 아트 원본 이미지를 불러오고 "9-슬라이스" 탭을 선택합니다.
2. 다운스케일 — 프리셋(1/2, 1/4, 1/8) 또는 커스텀 너비(높이는 비율 유지 자동 계산)로 축소합니다.
   - 픽셀아트는 "픽셀아트 (nearest)"를 체크하면 스무딩 없이 축소됩니다
   - 일반 이미지는 절반씩 단계적 축소(1024 → 512 → 256)로 고품질 리샘플됩니다
   - 다른 프리셋을 다시 누르면 항상 원본 기준으로 재축소합니다 (누적 축소로 인한 품질 저하 없음)
3. 보더 — 축소 시점의 보더가 자동으로 환산됩니다 (`border_small = round(border_orig / k)`).
   필요하면 축소본 기준으로 다시 조정합니다.
4. 자동 검증 — 축소 적용 시 툴이 다음을 자동 설정합니다.
   - Pixels Per Unit Multiplier = 1/k (예: 1/4 축소 시 0.25)
   - 늘림 미리보기 크기 = 원본 크기 → 미리보기가 "원본 vs 축소+9슬라이스를 원본 크기로 렌더"
     비교가 되어 동일하게 보이는지 즉시 확인할 수 있습니다
5. Unity 적용
   - "축소 PNG 내보내기"로 `<텍스처이름>_<너비>x<높이>.png`를 받아 프로젝트에 넣습니다
   - .cs 스크립트로 보더를 적용합니다 (주석에 축소 정보와 권장 Multiplier 안내 포함)
   - RectTransform 크기는 원본 크기(예: 1024x1024) 그대로 두고,
     Image의 Pixels Per Unit Multiplier를 안내된 값(예: 0.25)으로 설정합니다
   - JSON에는 `sourceTexture`(원본/축소 크기, scaleFactor)가 포함됩니다

근거: `screenBorder = border_small * canvasRefPPU / (spritePPU * multiplier)`이고
canvasRefPPU = spritePPU 기준 multiplier = 1/k이면 `screenBorder = border_small * k = border_orig`,
즉 화면상 보더 두께가 원본과 동일해집니다.

"원본으로 되돌리기" 버튼은 작업 이미지를 원본으로 복원하고, 축소 전에 잡았던 보더와
Multiplier(1)를 되돌립니다.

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
js/downscale.js   다운스케일 (축소 계획/보더 환산/권장 Multiplier 계산은 DOM 비의존)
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
node test/downscale.test.mjs
```
