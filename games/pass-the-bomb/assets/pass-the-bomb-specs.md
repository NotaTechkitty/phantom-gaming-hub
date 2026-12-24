# SPEC: PASS THE BOMB — FINAL RULES & CONFIG (v2.1)

## 1. Tổng quan, Quy mô & Thời lượng
- **Mô hình:** 1 màn hình Host chiếu chung + tay cầm điện thoại quét QR (server-authoritative trên Cloudflare Workers + Durable Objects).
- **Quy mô tối ưu:** **12–20 người / 1 quả bom** (tối thiểu **3 người** mới được Start).
- **Cấu trúc trận:** Mặc định **4 vòng**, nghỉ giữa vòng **6s** (tổng trận ~4–5 phút).
  - **Thời lượng 1 quả bom (`roundSec`):** Tự tính theo số người sống đầu vòng `clamp(aliveCount * 4.5, 45, 95)` rồi nhân hệ số ngẫu nhiên `±12%` (làm tròn giây) để chống đoán giờ nổ.
  - **Kết thúc sớm:** Nếu sau một lần nổ chỉ còn **1 người sống sót**, trận đấu kết thúc ngay lập tức và trao chiến thắng cho người đó (không chờ hết 4 vòng).
  - **Cấu trúc mở rộng:** Bọc trạng thái bom trong mảng `bombs[]` (MVP = 1 bom) để dễ mở rộng 25–100 người (~15–20 người / bom) về sau.

---

## 2. Thao tác `Hold to Pass`, Hiển thị & Vai trò
- **Thao tác `Hold to Pass` (Chống spam & chống hack):**
  - Người đang giữ bom nhấn giữ liên tục **`1.2s–1.5s`** (mặc định `1400ms`, có thanh nạp lực) mới hoàn tất chuyền. Nhả tay sớm sẽ hủy nạp.
  - **Giao thức server-authoritative:** Client gửi `PASS_HOLD_START` → (tùy chọn `PASS_HOLD_CANCEL`) → `PASS_COMMIT`. Server kiểm tra tức thì qua WebSocket handler (không đợi alarm 1s): `now - holdStartAt >= requiredHoldMs - 120` (biên trễ mạng `120ms`).
  - **Ràng buộc UX Mobile:** Nút giữ bắt buộc có `touch-action: none`, `user-select: none`, `-webkit-touch-callout: none`; tự gửi `PASS_HOLD_CANCEL` khi dính `pointercancel`, `blur`, hoặc ẩn tab. Xin `Screen Wake Lock API` (fallback an toàn) và rung nhẹ (`navigator.vibrate`) khi nhận bom.
- **Hiển thị người nhận kế tiếp:**
  - **Điện thoại người đang giữ bom:** Hiện rõ `Chuyền tới: #<id> <NAME>` theo `roundOrder`. Nếu cờ `isNextRandom === true`, đổi thành `Chuyền tới: 🎲 NGẪU NHIÊN ???`.
  - **Màn hình Host:** **KHÔNG** hiển thị `roundOrder` hay pill `NEXT UP` (tránh lộ người kế tiếp). Chỉ hiện đồng hồ bom (hoặc `??:??`), người đang giữ, `HOLD TIME: X.Xs` (tuyệt đối **không** hiển thị `/ 8.0s`), hiệu ứng global, danh sách người sống và Live Log.
- **Quyền Host & Các trạng thái phụ:**
  - **Lobby (trước Start):** Setup thông số (`RULE_CONFIG`), giới hạn tên người chơi (tối đa 16 ký tự, tự xử lý trùng tên), quyền kick người treo máy.
  - **Trong trận:** Chỉ có nút **`Pause / Resume`** và nút **`Host Menu`** mở panel placeholder/skeleton. Khi `Resume`, bắt buộc **cộng bù `pausedDuration`** vào toàn bộ mốc timestamp đang hoạt động (`explodeAt`, `freezeUntil`, `speedUpUntil`, `holdStartAt`, `disconnectGraceAt`, `nextRollAt`).
  - **Late Join & `OUT`:** Người vào phòng sau khi trận đã bắt đầu hoặc người vừa bị nổ (`OUT`) tự động chuyển sang chế độ **Khán giả (`Spectator`)** xem bảng điểm và Live Log.

---

## 3. Hệ thống Điểm & Điều kiện Thắng
- **Điều kiện thắng:** Hết số vòng cấu hình (hoặc còn 1 người sống sót), **người còn sống có tổng `score` cao nhất** chiến thắng. Người bị nổ (`OUT`) bị loại khỏi bảng xếp hạng tranh giải.
- **Tiêu chí phá hòa (Tie-breaker):** `score` (làm tròn 2 chữ số thập phân) → `totalHoldSec` (tổng giây giữ có tính điểm cao hơn) → `holdCount` (số lần cầm bom nhiều hơn) → `graceUsedCount` (ít lần dùng bảo vệ rớt mạng hơn).
- **Tách bạch thời gian:** Điểm số và `effectiveHoldSec` luôn tính theo **giây thực (`realDeltaSec`)**, tuyệt đối **không** nhân `1.5×` khi `speed_up` đang chạy.
- **Bảng hệ số điểm theo vùng rủi ro (`timeRatio = bombRemaining / roundTotal`):**
  1. **`100% → 60%` (hiện đồng hồ):** **`×0.5` điểm/giây**, **KHÓA TRẦN TỐI ĐA `3.0s` tính điểm / mỗi lượt giữ** (tức tối đa **`1.50đ`/lượt** trong vùng hiện đồng hồ). Nếu giữ quá `3.0s` khi đồng hồ vẫn `>= 60%`, phần giây dư tính **`×0`** cho tới khi đồng hồ trôi xuống `< 60%`.
  2. **`60% → 20%` (ẩn đồng hồ `??:??`):** **`×1.25` điểm/giây** (không khóa trần `3s`).
  3. **`< 20%` (vùng `unstable`):** **`×2.0` điểm/giây** (không khóa trần `3s`).
- **3 trạng thái khóa cộng điểm (`×0`):**
  1. Đang bị **`freeze`**.
  2. Đang trong khoảng thời gian nạp lại phần tiến trình bị **`unstable`** ngắt (đóng băng `score` từ lúc bị ngắt cho đến khi nạp lại ngang mốc trước khi bị ngắt).
  3. Đang mất kết nối (**`disconnectGrace`**).

---

## 4. Ngưỡng Cố định & 5 Hiệu ứng Ngẫu nhiên
Tất cả xác suất chạy hoàn toàn trên server theo nhịp `1s` (không gửi dữ liệu bí mật xuống client):

### A. Cơ chế cố định
- **Ẩn đồng hồ (`timeRatio < 0.60`):** Đồng loạt chuyển hiển thị đồng hồ trên Host và điện thoại sang **`??:??`**, tăng nhịp cảnh báo thị giác/âm thanh.
- **Xáo trộn `roundOrder`:** Chạy Fisher–Yates đầu mỗi vòng mới (và sau pha phụ), kết hợp ưu tiên công bằng ở Mục 5.

### B. 5 hiệu ứng ngẫu nhiên
1. **Đóng băng (`freeze`):**
   - **Cửa sổ kích hoạt:** Chỉ roll khi `4.0s <= effectiveHoldSec <= 5.5s` và `timeRatio >= 0.20` (bỏ tỷ lệ nền ở `0–4s`, chặn kích hoạt mới khi `> 5.5s` hoặc `< 20%` để không chồng chết oan với mốc nổ ẩn).
   - **Thông số mặc định:** `~18%/giây`, thời lượng `3.0s–4.0s` (tối đa 1 lần/lượt giữ).
   - **Tác động:** Khóa cứng `Hold to Pass` (hủy thanh nạp), tốc độ điểm = `×0`, **tạm dừng bộ đếm `effectiveHoldSec`** dùng cho `overhold_boom` trong lúc bị băng (đồng hồ tổng `bombRemaining` vẫn tiếp tục trôi).
2. **Nổ đột ngột (`overhold_boom`) — Mốc ẩn ngẫu nhiên:**
   - **Khởi tạo mỗi lượt:** Ngay khi bom tới tay người giữ, server bốc bí mật **`secretOverholdSec = random(6.0, 8.5)`** (giây thực, không gửi xuống client).
   - **Kích hoạt:** Khi `effectiveHoldSec >= secretOverholdSec` (không tính thời gian `freeze`, `paused`, `disconnectGrace`) → nổ ngay lập tức, loại người giữ (`OUT`).
   - **Cảnh báo UI:** `HOLD TIME` đổi màu vàng từ `4.0s`, nhấp nháy đỏ từ `6.0s` trở đi.
   - **Bản vá pha phụ (chống mất lượt cả vòng):** Nếu nổ khi `timeRatio > 0.50` VÀ vòng hiện tại **chưa dùng pha phụ** (tối đa **1 pha phụ/vòng**): giữ nguyên số vòng hiện tại, giữ `roundTotal` gốc, đặt `bombRemaining = min(bombRemainingTrướcNổ, max(35, bombRemainingTrướcNổ))` (không nhảy ngược `timeRatio` về vùng cao hơn), xáo lại `roundOrder` cho nhóm còn lại rồi chơi tiếp. Nếu `timeRatio <= 0.50` hoặc đã dùng pha phụ → kết thúc vòng, chuyển sang vòng tiếp theo.
3. **Tăng tốc độ đếm (`speed_up` — Global):**
   - **Điều kiện:** `timeRatio < 0.70`, xác suất `~12%/s`, kéo dài `8–12s`, đẩy tốc độ trừ `bombRemaining` lên **`1.5×`**.
   - **Giới hạn:** Cooldown `12s`, tối đa **`1–2` lần/vòng**. Không ảnh hưởng tốc độ `effectiveHoldSec` hay `score`.
4. **Rơi ngẫu nhiên (`drop_random` — Global/Turn):**
   - **Điều kiện:** Chỉ kích hoạt khi `timeRatio < 0.50`.
   - **Chống bẻ kèo giữa thanh nạp:** Chốt cờ `isNextRandom` **ngay khi bắt đầu lượt giữ mới** (xác suất `~25–30%/lượt` ở vùng `< 50%`) thay vì đổi đột ngột khi người giữ đang nạp dở thanh `Hold to Pass`.
   - **Chọn đích:** Ưu tiên nhóm **`neverHeld`** còn online trước → sau đó chọn theo trọng số nghịch đảo `totalHoldSec` (loại trừ người đang giữ).
5. **Bất ổn (`unstable` — `< 20%`):**
   - **Điều kiện:** Bật khi `timeRatio < 0.20` (không áp dụng cho người đang bị `freeze`).
   - **Tác động mobile:** Rung nhẹ + kéo dài `requiredHoldMs` lên **`1900ms–2200ms`**; server có xác suất phát lệnh ngắt thanh nạp về `50%` (tối đa **1 lần/lượt**, kèm khóa điểm phần nạp lại). **Không** nhảy nút sát mép màn hình để giữ công bằng giữa các cỡ máy.
   - **Nhảy dây chuyền (tùy chọn trong config):** Giới hạn tối đa 1 lần/vòng và **cấm kích hoạt khi `bombRemaining < 3.0s`**.

---

## 5. Công bằng Phòng đông & Chống lách Rớt mạng
1. **Hàng đợi `neverHeld` & Tập `visitedInRound`:**
   - Theo dõi `neverHeld` (người còn sống chưa cầm bom từ đầu trận) và `visitedInRound` (đã cầm trong vòng hiện tại).
   - Khi chuyển lượt thường theo `roundOrder`, chọn người online kế tiếp **chưa có trong `visitedInRound`**; chỉ reset `visitedInRound` khi toàn bộ người online còn sống đều đã cầm trong vòng.
   - Đầu vòng mới: xếp `neverHeld` lên đầu `roundOrder`; sau đó ưu tiên người vòng trước cầm ở vùng `< 60%` hoặc hụt lượt, đẩy người đã cầm ở `100%–60%` xuống nửa sau.
   - Trọng số bù trừ cho chọn ngẫu nhiên: $\Delta_i = \bar{H} - \text{totalHoldSec}_i$, $w_i = \text{clamp}(1 + 0.6 \cdot \frac{\Delta_i}{\max(\bar{H}, 10)}, 0.25, 3.0)$.
2. **Bảo vệ rớt mạng (`disconnectGrace = 5s`) có chặn lách luật:**
   - Khi người giữ bom mất WebSocket: tạm dừng cộng `score` và dừng đếm `effectiveHoldSec`.
   - **Điều kiện được tự chuyền hộ:** Chỉ tự chuyền hộ sau `5s` nếu **`bombRemaining >= 5.0s`** VÀ người chơi còn lượt bảo vệ (giới hạn **tối đa 1 lần tự chuyền hộ / người / cả trận**).
   - **Chặn tắt Wi-Fi né chết sát giờ:** Nếu `bombRemaining < 5.0s` (hoặc đồng hồ bom chạm `0` trong lúc offline, hoặc đã dùng hết 1 lần bảo vệ): **KHÔNG tự chuyền hộ** — bom chạm `0` vẫn nổ loại người đó (`OUT`).

---

## 6. Ràng buộc Kỹ thuật (Cloudflare Workers + Durable Objects)
- **1 phòng = 1 `DurableObject`**, **SQLite backend (`new_sqlite_classes`)**, **WebSocket Hibernation API** + `ws.serializeAttachment()`.
- **1 Alarm đa tác vụ duy nhất (`scheduleNextAlarm`):** Gom `explodeAt`, `overholdAt`, `nextRollAt`, `freezeEndAt`, `speedUpEndAt`, `disconnectGraceAt`, `roundStartAt`, `cleanupAt`. **Tuyệt đối không dùng `setInterval`.**
- **Tối ưu SQLite & Mạng:** Chỉ flush xuống SQLite ở các sự kiện đổi trạng thái quan trọng (`join`, `start`, `pass`, `effect`, `explode`, `pause/resume`, `round_end`, `game_over`), không ghi mỗi giây. Gửi **delta packets** cho chuyển lượt/hiệu ứng, kèm `serverNow` để client ước lượng `serverTimeOffset`; chỉ gửi full state khi join/reconnect/chuyển vòng.
- **Session Reconnect:** Dùng `sessionStorage` theo tab (hoặc `?devSeat=` cho dev local test nhiều tab cùng origin) và hỗ trợ lưu khóa theo `roomCode` trên mobile để F5 quay lại đúng ghế.
- **Màn tổng kết cuối trận:** Top người sống sót theo `score`, kèm bảng thống kê công bằng (`totalHoldSec`, `holdCount`, `avgGroupHoldSec`, bảng log nổ).