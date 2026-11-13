# marketing-lab — 실제 원단을 소파에 정확히 입히는 방법 검증

목표: 원단을 "그럴듯하게 새로 그리는" 게 아니라 Supabase 원본 사진의 **색·짜임·반복 크기**를 그대로 유지한 채 소파에 적용.
승인 기준: 사용자 눈으로 원본과 80% 이상 비슷 (측정 점수 아님). 현재까지 홍보용 승인 결과 없음.

## 방법 (생성 모델이 원단 픽셀을 건드리지 않음)
1. `tools/weave_period.py` — 원본 사진 자기상관으로 반복 격자(px) 측정
2. `tools/refine_period.py` — 먼 거리 이동 NCC로 진짜 반복/반주기 구분, 정밀화
3. `tools/make_tile.py` — 반복 단위 **정수배**로 원본 픽셀을 재배치해 이음새 없는 타일 생성 (다시 그리지 않음)
4. `tools/ruler_ticks.py` (자 눈금 → px/mm) + `weave_period.py` (스와치 반복 → mm) + `match_scale.py`·`scale_candidates.py` (조직 전체 매칭·시각 대조) ⇒ 원본 mm/px
5. `tools/render_sofa.py` (Blender bpy) — mm 단위 UV로 3D 소파에 매핑, Cycles 렌더 (flat 보정 / full / close)
6. `tools/compare_sheet.py` — 원본 vs 렌더 근접을 같은 mm 배율로 나란히 + 반복 재측정 + ΔE2000

## 자 사진 (2026-11-13 수령: data/ruler/ruler1.jpg, ruler2.jpg — 채팅 첨부본 1500×2000)
- 라벨은 스와치 **아래**. 두 사진 배치 대조로 확인: 헤링본 = LD2101P-05 (Herringbone Silver), 굵은 바스켓 = LD2335P-03 (Aria Linen)
- 자 눈금 피팅 `tools/ruler_ticks.py`: 사진1 10.797 px/mm (51눈금/50mm, rms 0.21px, 구간 내 배율변화 0.8%) / 사진2 상단 11.008, 하단 11.410 (원근 3%) → 스와치 옆 구간 배율을 각각 사용
- 사용자 지시: **이미지(색·짜임)는 Supabase 원본, 자 사진은 조직 길이 측정에만**

## LD2101P-05 (헤링본) — 확정
- 실측 반복: 가로(셰브론) 12.42mm (사진1 12.58 / 사진2 12.25), 세로 6.13mm (6.15 / 6.11)
- 원본 반복: 가로 109.49px (6주기 NCC 0.46, 매우 규칙적), 세로 48.2~49.7px (원본 안에서도 3% 흔들림)
- 전체 조직 매칭 `tools/match_scale.py`: 회전 없음, 세로/가로 배율비 1.06~1.08이 최적 (등방 강제 시 일치도 하락) → 원본은 세로가 실물보다 촘촘
- **최종 배율: 가로 0.11341, 세로 0.12747 mm/px → 타일(6×13주기) 74.49 × 81.89 mm**
  (세로는 평면 렌더 재측정값이 스와치 실측과 같아지도록 보정: 렌더 가로 12.40 / 세로 6.13mm)
- 근접 렌더 재측정(원근 포함): 가로 12.22 / 세로 6.01mm (스와치 대비 −2.9% / −2.2%), ΔE2000 1.52
- 색: 종이 흰색 기준 보정 시 실물 스와치가 원본보다 약간 따뜻함(a*+1~2, b*+2~3, 채도 ΔE≈3). 지시대로 원본 색 사용
- 결과: out/LD2101P-05_close.png, _full.png, _sheet.png (사용자 승인 대기)

## LD2335P-03 (부클) — 보류
- 반복 피크만 보면 90° 회전·0.115 mm/px로 양축 일치(0.7%)하지만, 사진 속 실 덩어리는 가로로 길쭉 → 회전 후보와 방향 불일치
- 전체 조직 매칭은 여러 해(90°/0.115, 90°/0.16, 무회전/0.2+)로 갈림, 실 간격 스펙트럼도 무회전에선 가로·세로 동시 불일치
- 시각 비교(out/match/ARIA_candidates2.png): 무회전 0.15~0.17이 덩어리 크기는 가장 비슷하나 조직 성격(원본: 가는 바탕+드문 슬럽 / 스와치: 전면 굵은 바스켓)이 달라 보임
- → 원본 이미지가 이 스와치와 같은 로트/면인지 사용자 확인 필요. 추정 배율로 렌더하지 않음

## 소파 치수 (전부 디자인 가정, 측정값 아님)
W 2200 / D 920 / 다리 100 / 좌방석 상단 550 / 팔걸이 폭 170·높이 620 / 등쿠션 400 — `render_sofa.py` SOFA 상수

## 실행
```
uv venv --python 3.11 .venv
uv pip install --python .venv/Scripts/python.exe bpy==4.5.9 numpy pillow scipy
python -I tools/make_tile.py data/catalog/LD2101P-05.jpg --a=109.4417,-3.0917 --b=-0.1915,49.4192 --na 6 --nb 13 --ppa 110 --ppb 50 --origin 70,60 --flat 90 --margin 20 --out out/LD2101P-05_tile.png
.venv/Scripts/python.exe tools/render_sofa.py --tile out/LD2101P-05_tile.png --tile-mm 74.49,81.89 --shot close --res 1080,1350 --samples 96 --out out/LD2101P-05_close.png
python -I tools/compare_sheet.py --catalog data/catalog/LD2101P-05.jpg --catalog-mm-per-px 0.11341 --catalog-mm-per-px-y 0.12747 --close out/LD2101P-05_close.png --full out/LD2101P-05_full.png --crop-mm 40 --repeat-hint 12.42 --repeat-hint-y 6.13 --swatch data/ruler/ruler1.jpg --swatch-roi 620,360,1110,830 --swatch-ppm 10.797 --swatch-rot -1 --title "..." --out out/LD2101P-05_sheet.png
```
- 이 PC는 blender.org TLS 인증서 오류(SEC_E_UNTRUSTED_ROOT) → PyPI `bpy` 사용. 맥은 Blender 앱 또는 같은 bpy로 동일 스크립트 실행 가능.
- CPU(i5-8500) 기준 1080×1350, 64샘플: 근접 ~85초, 전체 ~65초

## 리빙룸 공간 (2026-11-13, LD2101P-05 근접·전체 사용자 승인 후)
- `tools/room_living.py`: 절차적 리빙룸 — 오크 마루, 회반죽 벽, 왼쪽 벽 창(포털 라이트), 러그, 트래버틴 원형 테이블, 사이드 테이블+스탠드, 플로어 램프, 벽 액자
- **비원단 소품만** 배치 (쿠션·커튼 없음): 검증 안 된 원단이 섞이지 않게. 다른 원단은 각각 자 사진 검증 후 추가
- 빛: Nishita 하늘(0.2) + 해(4.0, 방향 0.82/0.14/−0.56) — 해가 러그·바닥에 주로 떨어지게 해 소파 색이 직광으로 날아가지 않게 함. AgX, 노출 +1.6
- `tools/room_stats.py`: 마스크 렌더(*_mask.png)로 소파 원단 픽셀만 골라 원본과 Lab 비교. 초안 기준 밝은 부분 ΔE 3.8 (L 63 vs 59), 색조 ΔE 1.3
- 명령: `render_sofa.py --shot room --res 1080,1350 --samples 160 --view AgX --exposure 1.6 --sky 0.2 --cam=1.30,-2.95,1.0 --target=-0.05,0.05,0.62 --lens 27` (음수로 시작하는 값은 `=` 필수)

## 줌인 영상 (사용자 선택: 리빙룸 전체 → 근접까지 다가가며 짜임이 드러나게)
- 이유: 리빙룸 컷은 소파 앞면 0.276 px/mm → 헤링본 한 주기 3.4×1.7px라 안 보임. 같은 배율로 줄인 원본의 미세 대비 2.6% vs 렌더 2.8% → 렌더가 뭉갠 게 아니라 실물도 그 거리에선 안 보임
- `render_sofa.py --shot video`: 24fps 6초(144프레임). 0~11 정지(=12), 12~119 이동(108장만 렌더), 120~143 정지(=119)
  카메라: 리빙룸 구도 → 테이블 오른쪽으로 휘는 베지어 경로 → 승인된 근접 구도, 렌즈 27→50mm, smootherstep 가감속, 초점은 좌방석 앞면으로 이동
  프레임은 `out/video/fNNNN.png`로 저장, 이미 있는 프레임은 건너뜀(중단 후 이어 렌더 가능)
- `encode_video.py`: imageio-ffmpeg로 H.264 MP4 (yuv420p, faststart, CRF 16). Blender 내장 인코더는 bpy 모듈에서 메모리 오류로 실패
- `--device METAL` (맥 Apple Silicon GPU) / CUDA / OPTIX 지원

### 맥에서 실행 (Remote Control 세션)
```
git fetch && git checkout marketing-lab/sofa-render   # 스크립트 브랜치
cd marketing-lab
uv venv --python 3.11 .venv
uv pip install --python .venv/bin/python bpy==4.5.9 numpy pillow scipy imageio-ffmpeg   # bpy macOS arm64 220MB
mkdir -p data/catalog out
curl -o data/catalog/LD2101P-05.jpg "https://qkkobestkhkxlrjeuakt.supabase.co/storage/v1/object/public/Fabric-images/fabrics/LD2101P/LD2101P-05.jpg"
.venv/bin/python tools/make_tile.py data/catalog/LD2101P-05.jpg --a=109.4417,-3.0917 --b=-0.1915,49.4192 --na 6 --nb 13 --ppa 110 --ppb 50 --origin 70,60 --flat 90 --margin 20 --out out/LD2101P-05_tile.png
.venv/bin/python tools/render_sofa.py --tile out/LD2101P-05_tile.png --tile-mm 74.49,81.89 --shot video --res 1080,1350 --samples 64 --view AgX --exposure 1.6 --sky 0.2 --device METAL --out-dir out/video --out out/video/x.png
.venv/bin/python tools/encode_video.py --dir out/video --out out/LD2101P-05_pushin.mp4
```
- 타일은 Supabase 원본에서 결정적으로 다시 만들어지므로(같은 입력·같은 파라미터) 자 사진·out 폴더를 옮길 필요 없음

## 다음
1. 리빙룸 컷 사용자 확인 → 다른 각도/오피스·호텔 라운지
2. LD2335P-03: 원본 이미지 ↔ 스와치 대응 확인 (실물 대조 또는 원본 해상도 근접 사진)
3. 다른 원단(쿠션·스툴·커튼)은 각각 자 사진 검증 후 추가
4. 영상: Blender 카메라 이동 직접 렌더 가능 (CPU로는 프레임당 수 분 → GPU/맥 또는 해상도·샘플 조정 필요)
