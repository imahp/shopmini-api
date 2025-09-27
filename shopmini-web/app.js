// ==== AUTH (JWT) ====
const AUTH_KEY = 'shopmini_token';
function setToken(t){ localStorage.setItem(AUTH_KEY, t); }
function getToken(){ return localStorage.getItem(AUTH_KEY); }
function clearToken(){ localStorage.removeItem(AUTH_KEY); }

function authHeader(){
  const t = getToken();
  return t ? { 'Authorization': 'Bearer ' + t } : {};
}

// === CẤU HÌNH API BACKEND ===
const API_BASE = "http://localhost:3000"; // đổi nếu server chạy cổng khác

// === STATE ===
let currentPage = 1;
let pageSize = 12;
let total = 0;

// === DOM ===
const grid = document.getElementById("grid");
const statusEl = document.getElementById("status");
const pageInfo = document.getElementById("pageInfo");
const btnPrev = document.getElementById("prev");
const btnNext = document.getElementById("next");

// controls
const qSearch = document.getElementById("search");
const qCat = document.getElementById("catFilter");
const qMin = document.getElementById("priceMin");
const qMax = document.getElementById("priceMax");
const qSort = document.getElementById("sort");
const btnSearch = document.getElementById("btnSearch");
const btnReset = document.getElementById("btnReset");

// === HELPERS ===
const numberFormat = new Intl.NumberFormat("vi-VN");
const money = v => numberFormat.format(v) + " ₫";

// Chuẩn hoá URL ảnh: trả về link tuyệt đối + fallback
function normImg(u, placeholder = 'https://via.placeholder.com/600x600?text=No+Image') {
  if (!u || !String(u).trim()) return placeholder;
  const url = String(u).trim();
  return /^https?:\/\//i.test(url) ? url : (url.startsWith('/') ? (API_BASE + url) : (API_BASE + '/' + url));
}

// ==== STARS (rating) – đặt NGAY SAU money ====
function starsHTML(avg = 0, count = 0, { small = false } = {}) {
  // làm tròn 0.5
  const a = Math.max(0, Math.min(5, Number(avg) || 0));
  const full = Math.floor(a);
  const half = (a - full >= 0.5) ? 1 : 0;
  const empty = 5 - full - half;

  const star = '★', halfStar = '☆', emptyStar = '✩'; // có thể thay bằng SVG
  const cls = small ? 'stars small' : 'stars';

  return `
    <div class="${cls}" title="${a.toFixed(1)}/5 từ ${count} đánh giá">
      <span class="s">${star.repeat(full)}</span>
      ${half ? `<span class="s">${halfStar}</span>` : ''}
      <span class="s">${emptyStar.repeat(empty)}</span>
      <span class="rtext">(${count})</span>
    </div>
  `;
}

/* ==== BANK (VietQR) ====  👇 THÊM NGAY SAU HELPERS */
const BANK = {
  code: 'VCB',                // mã ngân hàng (ví dụ: VCB = Vietcombank)
  account: '1019975621',      // số tài khoản nhận
  name: 'TRAN ANH KHOA'            // tên chủ TK (in hoa, không dấu)
};

function buildVietQRUrl(amount, info){
  return `https://img.vietqr.io/image/${BANK.code}-${BANK.account}-compact.png`
       + `?amount=${amount}`
       + `&addInfo=${encodeURIComponent(info)}`
       + `&accountName=${encodeURIComponent(BANK.name)}`;
}
/* ==== HẾT PHẦN BANK ==== */

// ==== CART (localStorage) ====
const CART_KEY = 'shopmini_cart';
const readCart = () => JSON.parse(localStorage.getItem(CART_KEY) || '[]');
const writeCart = (c) => localStorage.setItem(CART_KEY, JSON.stringify(c));
const cartCount = (c) => c.reduce((s, it)=> s + it.qty, 0);
const cartTotal = (c) => c.reduce((s, it)=> s + (it.qty * (it.DiscountPrice>0? it.DiscountPrice : it.Price)), 0);

let lastItems = [];

function buildQuery(page = 1) {
  const params = new URLSearchParams();
  const search = qSearch.value.trim();
  const cat = qCat.value;
  const min = qMin.value.trim();
  const max = qMax.value.trim();
  const sort = qSort.value;

  if (search) params.set("search", search);
  if (cat) params.set("categoryId", cat);
  if (min) params.set("priceMin", min);
  if (max) params.set("priceMax", max);
  if (sort) params.set("sort", sort);
  params.set("page", page);
  params.set("pageSize", pageSize);

  return params.toString();
}

function productCard(p) {
  // lấy số sao từ API (tên field có thể khác nhau tuỳ backend JOIN)
  const avg = p.AvgRating ?? p.avgRating ?? p.RatingAvg ?? 0;
  const cnt = p.RatingCount ?? p.ratingCount ?? 0;

  const priceRow = (() => {
    if (p.DiscountPrice && p.DiscountPrice > 0) {
      return `
        <div class="priceRow">
          <span class="price">${money(p.DiscountPrice)}</span>
          <del>${money(p.Price)}</del>
          <span class="badge">Giảm</span>
        </div>`;
    }
    return `<div class="priceRow"><span class="price">${money(p.Price)}</span></div>`;
  })();

  const imgUrl = normImg(p.ImageUrl);

  return `
    <article class="card" data-id="${p.ProductID}">
      <a class="thumb" href="product.html?id=${p.ProductID}">
        <img src="${imgUrl}" alt="${p.Name}" onerror="this.src='${fallback()}'">
      </a>
      <div class="pad">
        <h3 class="name">
          <a href="product.html?id=${p.ProductID}">${p.Name}</a>
        </h3>
        <div class="meta">${p.CategoryName ?? ""}</div>
        <div class="rating">⭐ ${avg.toFixed(1)} / 5 (${cnt} lượt)</div>
        ${priceRow}
        <button class="btn-primary btn-add" data-id="${p.ProductID}">Thêm vào giỏ</button>
      </div>
    </article>`;
}

function fallback() {
  // ảnh fallback nếu thiếu ảnh thật
  return "https://via.placeholder.com/600x600?text=No+Image";
}

async function loadCategories() {
  try {
    const rs = await fetch(`${API_BASE}/api/categories`);
    const data = await rs.json();
    qCat.innerHTML = `<option value="">Tất cả danh mục</option>` +
      data.map(c => `<option value="${c.CategoryID}">${c.Name}</option>`).join("");
  } catch (e) {
    console.error(e);
    statusEl.innerHTML = `<span class="error">Không tải được danh mục: ${e.message}</span>`;
  }
}

async function loadProducts(page = 1) {
  statusEl.textContent = "Đang tải dữ liệu…";
  grid.innerHTML = "";
  try {
    const query = buildQuery(page);
    const rs = await fetch(`${API_BASE}/api/products?` + query);
    if (!rs.ok) throw new Error(`HTTP ${rs.status}`);
    const data = await rs.json();

    total = data.total ?? 0;
    currentPage = data.page ?? 1;
    pageSize = data.pageSize ?? 12;

    // render
    if (!data.items || data.items.length === 0) {
      grid.innerHTML = `<div class="empty">Không tìm thấy sản phẩm khớp bộ lọc.</div>`;
    } else {
      grid.innerHTML = data.items.map(productCard).join("");
      lastItems = data.items || [];
      grid.querySelectorAll('.btn-add').forEach(btn=>{
        btn.addEventListener('click', ()=>{
          const id = Number(btn.dataset.id);
          addToCart(id);
        });
      });
    }

    // status & pagination
    const start = (currentPage - 1) * pageSize + 1;
    const end = Math.min(currentPage * pageSize, total);
    statusEl.textContent = total
      ? `Hiển thị ${start}–${end} trong tổng ${numberFormat.format(total)} sản phẩm`
      : "Không có dữ liệu";
    renderPagination();
  } catch (e) {
    console.error(e);
    statusEl.innerHTML = `<span class="error">Lỗi tải sản phẩm: ${e.message}</span>`;
  }
}

function renderPagination() {
  const maxPage = Math.max(1, Math.ceil(total / pageSize));
  btnPrev.disabled = currentPage <= 1;
  btnNext.disabled = currentPage >= maxPage;
  pageInfo.textContent = `Trang ${currentPage}/${maxPage}`;
}

// === EVENTS ===
btnSearch.addEventListener("click", () => loadProducts(1));
btnReset.addEventListener("click", () => {
  qSearch.value = "";
  qCat.value = "";
  qMin.value = "";
  qMax.value = "";
  qSort.value = "newest";
  loadProducts(1);
});
btnPrev.addEventListener("click", () => currentPage > 1 && loadProducts(currentPage - 1));
btnNext.addEventListener("click", () => loadProducts(currentPage + 1));

// Enter để tìm nhanh
qSearch.addEventListener("keydown", e => { if (e.key === "Enter") loadProducts(1); });

// ===== BANNER SLIDER =====
// Ảnh banner lấy từ backend static: /images/banners/...
// -> Tạo thư mục: shopmini-api/public/images/banners/
// -> Thả ảnh: banner-1.jpg, banner-2.jpg, banner-3.jpg ...
const BANNERS = [
  "/images/banners/banner-1.jpg",
  "/images/banners/banner-2.jpg",
  "/images/banners/banner-3.jpg",
  "/images/banners/banner-4.jpg",
  "/images/banners/banner-5.jpg",
  "/images/banners/banner-6.jpg"
  // thêm nếu bạn có nhiều ảnh hơn
];

async function initBanner() {
  const slider = document.getElementById("bannerSlider");
  const dotsBox = document.getElementById("bannerDots");
  const btnPrev = document.getElementById("bannerPrev");
  const btnNext = document.getElementById("bannerNext");
  const banner = document.querySelector(".banner");

  // dựng slide
  slider.innerHTML = BANNERS.map((u,i)=>{
    const src = u.startsWith("/") ? (API_BASE + u) : u;
    return `
      <div class="slide" data-idx="${i}">
        <img src="${src}" alt="Banner ${i+1}">
        <!-- caption mẫu, muốn đổi text thì sửa ở đây hoặc bỏ đi -->
        <!--<div class="caption"><h2>Ưu đãi cực lớn</h2><p>Mua sắm ngay hôm nay</p></div>-->
      </div>`;
  }).join("");

  // dots
  dotsBox.innerHTML = BANNERS.map((_,i)=>`<div class="dot" data-idx="${i}"></div>`).join("");

  const dots = Array.from(dotsBox.querySelectorAll(".dot"));
  let idx = 0, timer = null, playing = true, N = BANNERS.length;

  function go(n){
    idx = (n+N)%N;
    slider.style.transform = `translateX(-${idx*100}%)`;
    dots.forEach((d,i)=>d.classList.toggle("active", i===idx));
  }

  function play(){
    if (timer) clearInterval(timer);
    playing = true; banner.classList.remove("paused");
    timer = setInterval(()=>go(idx+1), 3500);
  }
  function pause(){
    playing = false; banner.classList.add("paused");
    if (timer) clearInterval(timer);
  }

  btnPrev.onclick = ()=>{ pause(); go(idx-1); if (!playing) play(); };
  btnNext.onclick = ()=>{ pause(); go(idx+1); if (!playing) play(); };
  dots.forEach(d => d.onclick = ()=>{ pause(); go(+d.dataset.idx); if (!playing) play(); });

  banner.addEventListener("mouseenter", pause);
  banner.addEventListener("mouseleave", play);

  go(0); play();
}

// Open/close modals
const loginModal = document.getElementById('loginModal');
const registerModal = document.getElementById('registerModal');
document.getElementById('btnOpenLogin').onclick = ()=> loginModal.classList.remove('hidden');
document.getElementById('btnOpenRegister').onclick = ()=> registerModal.classList.remove('hidden');
Array.from(document.querySelectorAll('.btnClose')).forEach(b=> b.onclick = ()=> {
  loginModal.classList.add('hidden'); registerModal.classList.add('hidden');
});

// Login
document.getElementById('btnDoLogin').onclick = async ()=>{
  const lgStatus = document.getElementById('lgStatus');
  const emailOrPhone = document.getElementById('lgUser').value.trim();
  const password = document.getElementById('lgPass').value;
  if(!emailOrPhone || !password){ lgStatus.textContent = 'Nhập đủ thông tin'; return; }
  lgStatus.textContent = 'Đang đăng nhập...';
  try{
    const rs = await fetch(`${API_BASE}/api/auth/login`, {
      method:'POST', headers:{'Content-Type':'application/json'},
      body: JSON.stringify({ emailOrPhone, password })
    });
    const data = await rs.json();
    if(!rs.ok) throw new Error(data.error || 'Login failed');
    setToken(data.token);
    loginModal.classList.add('hidden');
    updateAuthUI(data.user);
  }catch(e){ lgStatus.textContent = 'Lỗi: '+e.message; }
};

// Register
document.getElementById('btnDoRegister').onclick = async ()=>{
  const rgStatus = document.getElementById('rgStatus');
  const fullName = document.getElementById('rgName').value.trim();
  const email = document.getElementById('rgEmail').value.trim() || null;
  const phone = document.getElementById('rgPhone').value.trim() || null;
  const password = document.getElementById('rgPass').value;
  if(!fullName || !password || (!email && !phone)){
    rgStatus.textContent = 'Nhập Họ tên, Mật khẩu và Email/SĐT'; return;
  }
  rgStatus.textContent = 'Đang tạo tài khoản...';
  try{
    const rs = await fetch(`${API_BASE}/api/auth/register`, {
      method:'POST', headers:{'Content-Type':'application/json'},
      body: JSON.stringify({ fullName, email, phone, password })
    });
    const data = await rs.json();
    if(!rs.ok) throw new Error(data.error || 'Register failed');
    setToken(data.token);
    registerModal.classList.add('hidden');
    updateAuthUI(data.user);
  }catch(e){ rgStatus.textContent = 'Lỗi: '+e.message; }
};

// Logout
document.getElementById('btnLogout').onclick = ()=>{
  clearToken(); updateAuthUI(null);
};

// Hiển thị tên người dùng nếu đã đăng nhập
async function updateAuthUI(user){
  const welcome = document.getElementById('authWelcome');
  const btnLogin = document.getElementById('btnOpenLogin');
  const btnRegister = document.getElementById('btnOpenRegister');
  const btnLogout = document.getElementById('btnLogout');

  if(!user){
    // nếu có token, lấy /me để hiển thị
    const t = getToken();
    if (t){
      try{
        const rs = await fetch(`${API_BASE}/api/auth/me`, { headers: authHeader() });
        if (rs.ok){
          const u = await rs.json();
          welcome.textContent = `Xin chào, ${u.FullName}`;
          btnLogin.style.display = 'none'; btnRegister.style.display = 'none'; btnLogout.style.display = '';
          return;
        }
      }catch(_){}
    }
    welcome.textContent = '';
    btnLogin.style.display = ''; btnRegister.style.display = ''; btnLogout.style.display = 'none';
  } else {
    welcome.textContent = `Xin chào, ${user.fullName}`;
    btnLogin.style.display = 'none'; btnRegister.style.display = 'none'; btnLogout.style.display = '';
  }
}

// Mở/đóng modal đăng nhập/đăng ký
function bindAuthModals() {
  const loginModal     = document.getElementById('loginModal');
  const registerModal  = document.getElementById('registerModal');
  const btnOpenLogin   = document.getElementById('btnOpenLogin');
  const btnOpenRegister= document.getElementById('btnOpenRegister');

  // Nếu thiếu phần tử (DOM chưa sẵn sàng), bỏ qua an toàn
  if (!loginModal || !registerModal || !btnOpenLogin || !btnOpenRegister) return;

  btnOpenLogin.onclick    = () => loginModal.classList.remove('hidden');
  btnOpenRegister.onclick = () => registerModal.classList.remove('hidden');

  document.querySelectorAll('.btnClose').forEach(b => {
    b.onclick = () => {
      loginModal.classList.add('hidden');
      registerModal.classList.add('hidden');
    };
  });
}

function addToCart(productId){
  const p = lastItems.find(x => x.ProductID === productId);
  if(!p) return alert('Không tìm thấy sản phẩm!');
  const cart = readCart();
  const idx = cart.findIndex(it => it.ProductID === productId);
  if(idx >= 0) {
    cart[idx].qty += 1;
  } else {
    // ✅ Chuẩn hoá ảnh + fallback online
    const img = normImg(p.ImageUrl);

    cart.push({
      ProductID: p.ProductID,
      Name: p.Name,
      ImageUrl: img,
      Price: p.Price,
      DiscountPrice: p.DiscountPrice || 0,
      qty: 1
    });
  }
  writeCart(cart);
  renderCartUI();
  document.getElementById("cartPanel").classList.add("open");
}

function changeQty(productId, delta){
  const cart = readCart();
  const it = cart.find(i => i.ProductID === productId);
  if(!it) return;
  it.qty += delta;
  if(it.qty <= 0){
    const i = cart.findIndex(i => i.ProductID === productId);
    cart.splice(i,1);
  }
  writeCart(cart);
  renderCartUI();
}

function clearCart(){ writeCart([]); renderCartUI(); }

function renderCartUI(){
  const cart = readCart();
  const cntEl = document.getElementById('cartCount');
  if (cntEl) cntEl.textContent = cartCount(cart);

  const wrap = document.getElementById('cartItems');
  if (wrap){
    wrap.innerHTML = cart.length ? cart.map(it=>{
      const img = normImg(it.ImageUrl);
      const price = it.DiscountPrice>0 ? it.DiscountPrice : it.Price;
      return `
        <div class="cart-item">
          <img src="${img}" alt="${it.Name}">
          <div class="info">
            <div class="name">${it.Name}</div>
            <div class="price">${money(price)}</div>
          </div>
          <div class="qty">
            <button data-id="${it.ProductID}" data-d="-1">-</button>
            <span>${it.qty}</span>
            <button data-id="${it.ProductID}" data-d="1">+</button>
          </div>
        </div>`;
    }).join('') : `<div class="empty">Giỏ hàng trống</div>`;

    wrap.querySelectorAll('button[data-id]').forEach(b=>{
      b.onclick = ()=> changeQty(Number(b.dataset.id), Number(b.dataset.d));
    });
  }

  const totalEl = document.getElementById('cartTotal');
  if (totalEl) totalEl.textContent = money(cartTotal(cart));
}

// Toggle panel giỏ (nếu bạn đã thêm HTML nút & panel)
(function bindCartUI(){
  const panel = document.getElementById('cartPanel');
  const btn = document.getElementById('btnCart');
  const close = document.getElementById('cartClose');
  const clear = document.getElementById('cartClear');
  const checkout = document.getElementById('cartCheckout');

  if(btn && panel){
    btn.onclick = ()=> panel.classList.toggle('hidden');
    document.addEventListener('keydown', (e)=>{
      if (e.key === 'Escape') panel.classList.add('hidden');
    });
  }
  close && (close.onclick = ()=> panel.classList.add('hidden'));
  clear && (clear.onclick = clearCart);
  checkout && (checkout.onclick = () => {
    const panel = document.getElementById('cartPanel');
    const modal = document.getElementById('checkoutModal');
    if (!getToken()) { 
      if (confirm('Hãy đăng nhập trước khi thanh toán.')) {
        // mở modal đăng nhập
        document.getElementById('loginModal')?.classList.remove('hidden');
      }
      return; 
    }
    const cart = readCart();
    if (!cart.length) { alert('Giỏ hàng trống.'); return; }
    modal?.classList.remove('hidden');   // mở modal Checkout
    panel?.classList.add('hidden');      // (tuỳ chọn) đóng panel giỏ
  });
})();

// ===== CHECKOUT: ĐẶT HÀNG =====
const checkoutModal = document.getElementById('checkoutModal');
const btnPlaceOrder = document.getElementById('btnPlaceOrder');

// === QR MODAL (mở QR độc lập) ===
const qrModal   = document.getElementById('qrModal');
const qrImg2    = document.getElementById('qrImg2');    // IMG trong modal QR
const qrOrder   = document.getElementById('qrOrder');
const qrAmount2 = document.getElementById('qrAmount');  // text số tiền trong modal QR
const qrCopy    = document.getElementById('qrCopy');
const qrClose   = document.getElementById('qrClose');
const qrStatus  = document.getElementById('qrStatus');

qrClose && (qrClose.onclick = () => qrModal?.classList.add('hidden'));
qrCopy && (qrCopy.onclick = async () => {
  try {
    const msg = `Thanh toan don #${qrOrder?.textContent}`;
    await navigator.clipboard.writeText(msg);
    if (qrStatus) qrStatus.textContent = 'Đã copy nội dung chuyển khoản.';
  } catch {
    if (qrStatus) qrStatus.textContent = 'Không copy được – vui lòng nhập tay.';
  }
});

// Toggle ô QR theo phương thức
const methodSelect = document.getElementById('ckMethod');
const bankBox = document.getElementById('bankBox');
const qrImg = document.getElementById('qrImg');
const qrNoteEl = document.getElementById('qrNote');
const bankAccEl = document.getElementById('bankAcc');
const bankNameEl = document.getElementById('bankName');

bankAccEl && (bankAccEl.textContent = BANK.account);
bankNameEl && (bankNameEl.textContent = BANK.name);

// Khi người dùng chọn "chuyển khoản" -> hiện box (tạm), tính QR tạm theo tổng giỏ
methodSelect && methodSelect.addEventListener('change', () => {
  const v = methodSelect.value;
  if (!bankBox) return;
  if (v === 'bank') {
    const t = cartTotal(readCart());          // tổng hiện tại
    const note = 'SM-PREVIEW';                // ghi chú tạm khi chưa có orderId
    const url = buildVietQRUrl(t, note);
    qrImg && (qrImg.src = url);
    qrNoteEl && (qrNoteEl.textContent = note);
    bankBox.classList.remove('hidden');
  } else {
    bankBox.classList.add('hidden');
  }
});

// Đóng modal checkout khi bấm các nút .btnClose (bạn đã có bind chung ở trên)
document.querySelectorAll('.btnClose').forEach(b => {
  b.addEventListener('click', () => checkoutModal?.classList.add('hidden'));
});

btnPlaceOrder && btnPlaceOrder.addEventListener('click', async () => {
  const ckStatus  = document.getElementById('ckStatus');
  const fullName  = document.getElementById('ckName')?.value.trim();
  const phone     = document.getElementById('ckPhone')?.value.trim();
  const address   = document.getElementById('ckAddress')?.value.trim();
  const note      = document.getElementById('ckNote')?.value.trim() || '';
  const method    = document.getElementById('ckMethod')?.value || 'cod';

  const cart = readCart();
  if (!cart.length) { ckStatus.textContent = 'Giỏ hàng trống.'; return; }
  if (!fullName || !phone || !address) {
    ckStatus.textContent = 'Vui lòng nhập đủ họ tên, điện thoại và địa chỉ.'; 
    return;
  }

  const clientTotal = cartTotal(cart);
  ckStatus.textContent = 'Đang đặt hàng...';

  try {
    const payload = {
      fullName, phone, address, note,
      paymentMethod: method,                    // 'cod' | 'bank'
      items: cart.map(x => ({
        ProductID: x.ProductID,
        Qty: x.qty,
        Price: x.Price,
        DiscountPrice: x.DiscountPrice || 0
      }))
    };

    const rs = await fetch(`${API_BASE}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type':'application/json', ...authHeader() },
      body: JSON.stringify(payload)
    });
    const data = await rs.json();
    if (!rs.ok) throw new Error(data.error || 'Đặt hàng thất bại');

    // Chuẩn hoá field trả về
    const orderId = data.OrderID ?? data.orderId ?? data.id ?? data.Id;
    const total   = Number(
      data.Total ?? data.total ?? data.amount ?? data.grand ?? clientTotal
    );
    
    const productNames = cart.map(x => `${x.Name} (x${x.qty})`).join(', ');

    // Nếu là chuyển khoản => mở modal QR riêng để quét
    if (method === 'bank') {
      // (tuỳ bạn) dọn giỏ cho nhẹ UI
      writeCart([]);
      renderCartUI();

      const code = `SM-${String(orderId).padStart(6,'0')}`;
      const url  = buildVietQRUrl(total, code);

      // Đóng checkout, mở modal QR
      checkoutModal?.classList.add('hidden');

      if (qrModal) {
        qrOrder  && (qrOrder.textContent  = code);
        qrAmount2&& (qrAmount2.textContent = money(total));
        qrImg2   && (qrImg2.src = url);
        qrStatus && (qrStatus.textContent  = '');
        qrModal.classList.remove('hidden');
      }
      alert(
        'Đặt hàng thành công (chờ thanh toán)!\n'
        + `Mã đơn: #${code}\n`
        + `Sản phẩm: ${productNames}\n`
        + `Vui lòng quét QR để chuyển khoản số tiền: ${money(total)}.`
      );
      return; // dừng ở đây để khách quét QR
    }

    // Nếu là COD => dọn giỏ + thông báo xong ngay
    writeCart([]);
    renderCartUI();
    checkoutModal?.classList.add('hidden');

    alert(
      'Đặt hàng thành công!\n'
      + `Mã đơn: #${String(orderId).padStart(6,'0')}\n`
      + `Sản phẩm: ${productNames}\n`
      + `Tổng cộng: ${money(total)}`
    );
  } catch (e) {
    ckStatus.textContent = 'Lỗi: ' + e.message;
  }
});

// === BOOT ===
(async function boot() {
  bindAuthModals();
  renderCartUI();   
  await initBanner();
  await updateAuthUI(null); 
  await loadCategories();
  loadProducts(1);
})();
