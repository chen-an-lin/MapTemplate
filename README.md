# 圖台範本（Node.js 後端）

所有圖層資料都由後端程式**即時產生**，同一份資料可輸出 GeoJSON、CSV、KML。前端是 Leaflet，左側選單切換圖層。

## 啟動

```
npm start
```

開啟 http://localhost:8000 。需要 Node.js 18 以上，**不需要 npm install**（沒有任何第三方套件）。

- 改 port：`PORT=9000 npm start`　開放區網：`HOST=0.0.0.0 npm start`
- 開發時自動重啟：`npm run dev`
- 檢查所有資源的輸出是否合法：`npm run check`

> 目前沒有登入驗證。要放到公開網路前，請先加上驗證與權限控管。

## 資料夾

```
server.js          HTTP 伺服器、API 路由、參數處理
lib/repo.js        資料存取層 ← 接你的資料庫改這裡
lib/geo.js         距離、緩衝區、點在面內、沿線取點等地理運算
lib/formats.js     GeoJSON → CSV / KML
lib/georef.js      圖片定位（四角點、多點控制點的轉換與殘差）
lib/registry.js    啟動時載入 resources/ 內所有資源
resources/         每個檔案 = 一個圖層（新增圖層就是新增一個檔案）
static/            前端（index.html、app.js、style.css）
scripts/check.js   自我檢查
```

## 內建範本

| 類型 | 資源檔 | 示範的做法 |
|---|---|---|
| 面 | `05-admin-boundary.js` | **縣市 → 鄉鎮市區 → 村里連動選單**，選了就框出邊界並縮放到最後選的那一層；名稱標籤、不攔截點擊 |
| 點 | `10-farms.js` | 查詢 + 篩選參數 + 依地圖範圍載入（bbox）+ 叢集 |
| 點 | `20-vehicles-live.js` | 即時資料：每次請求依時間算位置，前端每 3 秒自動更新；依類別設色 |
| 點 | `30-air-stations.js` | 依數值分級設色（PM2.5） |
| 線 | `40-bus-routes.js` | 折線、計算長度、依類別設色 |
| 線 | `50-gps-track.js` | 程式產生軌跡，參數：亂數種子、點數 |
| 線 | `60-farm-station-links.js` | 兩組點做運算：每間畜牧場連到最近的監測站，依距離設色 |
| 面 | `70-towns.js` | 讀 `town.geojson` 的真實鄉鎮界線，用「點在面內」統計畜牧場數，依數量設色；可選縣市、可選是否顯示沒有畜牧場的鄉鎮 |
| 面 | `72-pop-density-county.js` | 縣市人口密度（人口數 ÷ 面積），依密度分級設色 |
| 面 | `74-pop-density-town.js` | 鄉鎮市區人口密度；可選縣市，沒選縣市時依地圖範圍載入 |
| 面 | `80-service-area.js` | 緩衝區（Buffer），參數：半徑、狀態 |
| 面 | `90-grid-density.js` | 網格統計，把點聚合成方格，參數：格子大小 |
| 圖片 | `95-images.js` | **把圖片貼到地圖上**：範圍定位、四角點、多點控制點（含殘差點圖層） |
| 線上圖資 | `100-external.js` | WMTS / XYZ 圖磚、WMS（不經過後端產生） |

## 新增一個圖層

在 `resources/` 新增一個 `.js` 檔，重新啟動即可，前端與 API 都不用改：

```js
const { feature, featureCollection } = require('../lib/geo');

module.exports = {
  id: 'my_layer',                  // 英數、底線、連字號；不可重複
  name: '我的圖層',
  group: '點圖層',                  // 側欄分組標題
  order: 15,                       // 排序（小的在前）
  geometry: 'point',               // point | line | polygon（npm run check 會驗證輸出是否相符）
  style: { color: '#2e86ab' },
  popup_title: 'name',             // 點選物件時 popup 的標題欄位
  async generate({ bbox, params, now }) {
    // 在這裡查資料庫或做運算，回傳 FeatureCollection
    return featureCollection([
      feature({ type: 'Point', coordinates: [120.44, 23.48] }, { name: '範例' }, 1)
    ]);
  }
};
```

### 資源欄位

| 欄位 | 說明 |
|---|---|
| `style.color` / `weight` / `radius` | 顏色、線寬、點半徑 |
| `style.fillOpacity` / `outline` | 面的填色透明度、外框顏色 |
| `style.cluster: true` | 點很多時合併顯示（點位同座標時，放大到最大層級會散開） |
| `style.colorBy` | 設色：`{ field, map: {值: 顏色} }` 依類別；`{ field, breaks: [...], colors: [...] }` 依數值分級（colors 數量 = breaks 數量 + 1）。側欄會自動產生圖例 |
| `params` | 篩選參數，前端自動長出控制項。型別：`select`、`number`（可設 min / max / step）、`text`。後端只接受有宣告的參數，並檢查型別與範圍 |
| `bbox: true` | 地圖移動後，只向後端取目前範圍的資料（資料量大時使用）。`generate` 會收到 `bbox = [西, 南, 東, 北]` |
| `refresh: 秒數` | 勾選後前端定時重新取得（即時資料） |
| `default_on: true` | 一進來就開啟 |
| `fit: true` | 篩選參數改變後，地圖自動縮放到結果範圍 |
| `style.interactive: false` | 這個圖層不攔截滑鼠點擊（大面積的面圖層建議關閉，才不會蓋住下面圖層的 popup） |
| `style.label: '欄位'` | 在物件中央顯示該欄位的文字 |
| 參數 `depends_on: '父參數'` | 連動選單，可以多層：父參數改變時，前端向 `/options` 重新取得這個參數的選項，並依序重設它底下每一層；`options` 函式會收到目前的參數值 |
| 參數 `visible: () => 布林` | 回傳 false 時，這個參數不會出現在介面上（例如沒有村里檔時隱藏村里選單） |
| Feature 的 `focus: true` | 設在 `generate()` 回傳的 Feature 上（不是 properties）；搭配 `fit: true`，縮放時只看這些物件 |
| 參數 `empty_label` | 空值選項的顯示文字（預設「全部」） |
| 參數 `match(raw, options)` | 選用：讓別名（例如「台」與「臺」）對應到正式名稱 |

### 圖磚與 WMS（不需要 generate）

```js
{ id: 'x', name: '圖磚', group: '線上圖資', type: 'tile',
  source: { url: 'https://…/{z}/{y}/{x}', attribution: '© …', maxZoom: 18 } }

{ id: 'y', name: 'WMS', group: '線上圖資', type: 'wms',
  source: { url: 'https://…/service', layers: '圖層名', format: 'image/png' } }
```

### 圖片疊合（type: 'image'）

把圖片（PNG、JPEG、GIF、SVG、WebP）放到 `static/images/`，在資源檔寫好定位方式，三種擇一：

```js
// 1. 範圍：正北朝上、不旋轉
{ id: 'a', name: '規劃圖', type: 'image',
  source: { url: '/images/plan.png', bounds: [西, 南, 東, 北] } }

// 2. 四角點：可旋轉、傾斜、透視（梯形）。順序：左上、右上、右下、左下
{ id: 'b', name: '配置圖', type: 'image',
  source: { url: '/images/site.png', corners: [[經,緯], [經,緯], [經,緯], [經,緯]] } }

// 3. 多點控制點：圖片上的像素位置（左上角為 0,0）對應到經緯度，最小平方求轉換
{ id: 'c', name: '舊地圖', type: 'image',
  source: { url: '/images/old.jpg', method: 'poly2', gcps: [
    { pixel: [599, 262], lnglat: [120.4296, 23.5513] }, … ] } }
```

| method | 最少點數 | 適用 |
|---|---|---|
| `affine`（預設） | 3 | 掃描圖：平移、旋轉、縮放、傾斜 |
| `projective` | 4 | 斜拍的照片（透視） |
| `poly2` | 6 | 紙張伸縮、舊地圖這類不均勻變形 |

- 控制點多於最少點數時，側欄會顯示 **RMS 誤差（公尺）**。`95-images.js` 另外示範把控制點做成點圖層，依殘差設色，點一下可以看每點差多少；誤差特別大的點通常是點錯位置。
- 控制點要**分散在圖片四周**，不要擠在一起或排成一直線；`poly2` 在控制點範圍外會快速失真。
- 運算在後端啟動時完成（`lib/georef.js`），設定有錯會直接啟動失敗並說明原因。改了控制點要重新啟動。
- 圖片用外部網址時，`gcps` 需要另外指定 `source.size: [寬, 高]`（像素），因為後端讀不到圖檔。
- 圖片疊在底圖之上、點線面圖層之下，可調透明度、按「定位」縮放過去。

## 行政區界線（縣市、鄉鎮市區）

側欄最上方的「行政區界線」：先選縣市，地圖框出縣市邊界並縮放過去；再選鄉鎮市區，就再框出該鄉鎮的邊界；
再選村里，就框出該村里。鄉鎮清單會隨縣市連動，村里清單會隨鄉鎮連動（沒選鄉鎮時，村里清單是空的）。目前**預設是「示意界線」**（非官方、形狀是六邊形），畫面上會有警告，只是讓你先確認功能；
要用真實邊界，請放入官方界線檔：

1. 到政府資料開放平臺下載（提供機關：內政部國土測繪中心，授權：政府資料開放授權條款第 1 版，使用時請標示來源）：
   - 「鄉鎮市區界線(TWD97經緯度)」，欄位有 TOWNID、TOWNCODE、COUNTYNAME、TOWNNAME、TOWNENG、COUNTYID、COUNTYCODE
   - 「直轄市、縣市界線(TWD97經緯度)」
   下載的是 Shapefile（SHP）。
2. 轉成 GeoJSON，放到 `data/boundaries/`，檔名固定為 `county.geojson`、`town.geojson`。
   轉檔可以用 QGIS 匯出，或用指令（以下指令請依你的檔名與工具版本調整）：
   ```
   mapshaper TOWN_MOI_xxxxxxx.shp encoding=utf8 -o town.geojson format=geojson
   mapshaper COUNTY_MOI_xxxxxxx.shp encoding=utf8 -o county.geojson format=geojson
   ```
   TWD97 經緯度與 WGS84 的差異在公尺以內，網頁顯示可以直接當 WGS84 用。
3. 重新啟動。啟動訊息會顯示載入的筆數。

也可以用現成的簡化版 GeoJSON（例如 GitHub 上的 plotdb/pdmaptw，已簡化、EPSG:4326；不適合面積量測）。
**欄位名稱以你下載的檔案為準**：載入程式認得 `COUNTYNAME`、`TOWNNAME`、`COUNTYCODE`、`TOWNCODE`、`name`、`code` 等，
不同的話，到 `lib/boundaries.js` 最上面的 `KEYS` 加一個名稱即可。

- **村里（選用）**：放 `village.geojson`（屬性需有 `COUNTYNAME`、`TOWNNAME`、`VILLNAME`，官方村里界檔就是這些欄位）。
  沒有這個檔案時，介面上不會出現「村里」選單。檔案很大（全台灣幾十 MB），所以**第一次選到村里時才讀取**，不拖慢啟動；
  只簡化被選到的那幾筆。官方 SHP 在政府資料開放平臺「村里界歷史圖資(TWD97經緯度)」（https://data.gov.tw/dataset/130549），
  轉檔方式與縣市、鄉鎮相同（EPSG:4326、UTF-8）。也可以直接用你系統裡原本的 `village_boundary.geojson`，複製過來改名即可
  （欄位名稱不同的話，到 `lib/boundaries.js` 的 `KEYS` 加一個名稱）。
- 縮放：地圖縮放到「最後選的那一層」（resources 裡的 `focus`），所以選了鄉鎮會縮放到鄉鎮，不是整個縣市。
- 只有 `town.geojson`、沒有 `county.geojson`：選縣市時會改用該縣市所有鄉鎮的界線（看得到鄉鎮之間的分界線）。
- 官方界線很細、檔案很大，後端載入時會做簡化（預設 0.0002 度，約 20 公尺）。可用 `SIMPLIFY_DEG=0.0005 npm start` 調整，`0` 表示不簡化。
  簡化只用於顯示，不適合面積量測。
- 比對名稱時「台」與「臺」視為相同。
- 資料夾位置可用 `BOUNDARY_DIR=/path/to/dir` 指定。

### 界線檔太大時：只留需要的縣市

全台灣的界線檔很大（尤其村里），載入慢又佔記憶體。如果只用到部分縣市，有兩種做法：

**做法一：把檔案裁小（建議）**
```
npm run filter-boundaries -- 嘉義市
npm run filter-boundaries -- 嘉義市 嘉義縣
```
會把 `county / town / village.geojson` 裁成只留指定縣市（「台」與「臺」都可以），並把座標縮到小數 6 位。
就地覆蓋，覆蓋前會先把原始完整檔備份到 `data/boundaries/_backup/`（只備份一次）；之後想改留別的縣市，再執行一次，會從備份的完整檔重新裁。
縣市名稱打錯的話，不會動到任何檔案，並會列出檔案裡有哪些縣市。
選項：`--precision 5`（座標小數位數）、`--simplify 0.0002`（順便簡化，約 20 公尺）、`--out 資料夾`（輸出到別處，不動原檔）、`--in 資料夾`。
完成後重新啟動服務。

**做法二：啟動時只載入指定縣市**
```
BOUNDARY_COUNTIES=嘉義市,嘉義縣 npm start
```
縣市、鄉鎮、村里選單都只會出現這些縣市。但檔案仍然要整份讀進來再過濾，所以不會變快；要加快載入，請用做法一。
（Windows：命令提示字元用 `set BOUNDARY_COUNTIES=嘉義市,嘉義縣` 後再 `npm start`；PowerShell 用 `$env:BOUNDARY_COUNTIES="嘉義市,嘉義縣"`。）

## 人口密度（縣市、鄉鎮市區）

「人口統計」分組有兩個圖層：縣市人口密度、鄉鎮市區人口密度，依密度分級設色（兩個圖層共用同一組色階，顏色可以互相比較；級距在 `resources/72-pop-density-county.js` 最上面的 `BREAKS`，是我預設的值，可自行調整）。

**密度 = 人口數 ÷ 界線面積。** 面積是用 `county.geojson`、`town.geojson` 的幾何計算（在簡化之前的原始形狀上算），所以需要先放好界線檔。
這個面積可能和官方公布的「土地面積」略有差異（界線是否包含河川、海岸線的處理不同），因此密度和官方公布的數字會有小差距。

**縣市的人口密度優先用「公布值」。** `data/county-density.csv`（欄位：`縣市`、`人口密度`，單位：人／平方公里）放了 22 個縣市的公布值，
縣市圖層直接用它，所以縣市圖層**不需要人口檔**（只需要 `county.geojson` 畫範圍）。檔案裡沒有的縣市，才改用「人口數 ÷ 界線面積」自己算。
圖層的 popup 會標示「密度來源」。想換成別的年度的公布值，直接改這個檔案即可，不用重啟。
這份公布值的統計年度與來源，請自行補在這裡備查；鄉鎮市區圖層沒有公布值，仍然是用人口檔計算。

**縣市密度沒有套用時怎麼查**：勾選「縣市人口密度」後，看側欄該圖層底下那行說明文字：

| 說明文字 | 原因 |
|---|---|
| 人口密度採用公布值（…，22 個縣市） | 正常，已套用 |
| 找不到 data/county-density.csv | 檔案不在 `data` 資料夾，或檔名不對 |
| 縣市密度檔讀取失敗：需要「縣市」與「人口密度」兩個欄位 | 欄名被改掉，或存成 UTF-16（Excel 的「Unicode 文字」）；請存成「CSV UTF-8」或「CSV（逗號分隔）」 |
| 公布值檔（N 筆）找不到這些縣市：… | 檔案裡的縣市名稱和 `county.geojson` 的 `COUNTYNAME` 不一致 |
| 完全沒有以上文字（沒有「採用公布值」） | 執行的還是舊版程式，請整包更新後重新啟動 |

注意：**改 CSV 不用重啟，但更新程式檔（`lib/`、`resources/`）一定要重啟服務**，瀏覽器再按 F5。

**人口資料放在 `data/population.csv`**（UTF-8 或 Big5 都可以；範本表頭見 `data/population.template.csv`）。程式會自己彙總，下面三種格式都可以：

| 格式 | 欄位 |
|---|---|
| 鄉鎮層級 | `縣市`、`鄉鎮市區`、`人口數` |
| 區域別 | `區域別`（例如 嘉義縣民雄鄉）、`人口數` |
| 村里層級 | 同上，每個村里一列；會自動加總到鄉鎮 |

- 縣市人口 = 該縣市所有鄉鎮人口加總。
- 檔案有 `統計年月` 欄位時，只取最新的一個月（避免多個月份被重複加總）。圖層的資訊列會顯示用的是哪個月。
- 「台」與「臺」視為相同；人口數可以有千分位逗號。
- 欄位名稱不同時，到 `lib/population.js` 最上面的 `COLS` 加一個名稱。
- 修改 `population.csv` 後**不用重啟**，重新勾選圖層（或重新整理）就會讀到新的。
- 找不到人口的鄉鎮會顯示為灰色「無資料」，並在圖層資訊列提示有幾個對不上（通常是名稱不一致）。
- 沒有人口檔時：用真實界線的話，全部顯示「無資料」；用示意界線的話，會顯示示意人口（有警告）。

人口資料來源：內政部戶政司「村里戶數、單一年齡人口(新增區域代碼)」（https://data.gov.tw/dataset/77132，107 年起按月提供；
104–106 年在 https://data.gov.tw/dataset/32973）。欄位有 統計年月、區域別代碼、區域別、村里、戶數、人口數 等，授權為政府資料開放授權條款第 1 版。
該頁面提供的是 API（JSON、分頁），若沒有直接的 CSV 下載連結，需要先轉成 CSV 再放進來。

## 接你的資料庫

資源檔只呼叫 `lib/repo.js` 的函式。把 `queryFarms()` 等函式改成查你的資料庫（SQL Server、PostgreSQL、MySQL…），
在函式內組出同樣的物件陣列即可，`resources/` 與前端都不用動。
`bbox` 建議在 SQL 的 WHERE 做過濾，不要把全部資料撈回來再用程式篩。

## API

| 路徑 | 說明 |
|---|---|
| `GET /api/resources` | 資源目錄（含參數、圖例設定、下載連結） |
| `GET /api/resources/<id>/options?param=<名稱>&…` | 連動選單：依目前的參數值，取得某個 select 參數的選項 |
| `GET /api/resources/<id>/geojson` | GeoJSON；可加資源宣告的參數與 `bbox=西,南,東,北` |
| `GET /api/resources/<id>/csv` | CSV（UTF-8 含 BOM，Excel 可直接開）。非點狀物件的 lng / lat 為外框中心點 |
| `GET /api/resources/<id>/kml` | KML（可匯入 Google Earth） |

GeoJSON 最上層多一個 `_meta`（筆數、是否被截斷、產生時間），Leaflet 會忽略它。
前端的下載連結會帶上目前的篩選參數，所以下載的內容和畫面上看到的一致。

## 尚未包含

- 登入與權限（例如依角色隱藏圖層）：要在後端的 `/api/resources` 與資料 API 一起過濾，只藏前端按鈕不安全。
- 座標系轉換：目前一律 WGS84 經緯度；TWD97 需要先轉換。
- 檔案上傳（CSV、KML、GeoJSON 轉圖層）：這版所有資源都由後端產生，所以拿掉了。需要的話可以再加。
- Shapefile、GeoTIFF 等格式：需要額外套件。
