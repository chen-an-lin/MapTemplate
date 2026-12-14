把官方界線檔放在這個資料夾（GeoJSON，EPSG:4326 經緯度、UTF-8）：

  county.geojson   縣市界線     （屬性需有 COUNTYNAME）
  town.geojson     鄉鎮市區界線 （屬性需有 COUNTYNAME、TOWNNAME）
  village.geojson  村里界線，選用（屬性需有 COUNTYNAME、TOWNNAME、VILLNAME）

放好後重新啟動服務，瀏覽器重新整理。
三個檔案都不存在時，圖台會使用「示意界線」（非官方，僅供測試）。
沒有 village.geojson 時，介面上不會出現「村里」選單。
詳細說明請看專案根目錄的 README.md「行政區界線」一節。
