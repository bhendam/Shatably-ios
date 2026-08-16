/* ============================================================
   شطبلي — منطق التطبيق
   ------------------------------------------------------------
   قواعد أساسية في الكود:
   1) كل المبالغ تُخزَّن كأعداد صحيحة بالقروش (minor units) وليس
      أرقاماً عشرية، لتفادي أخطاء الفاصلة العائمة في الجمع.
   2) أي تعديل على البيانات يمرّ عبر commit() التي تحفظ أولاً،
      وترجع البيانات لحالتها السابقة لو فشل الحفظ (امتلاء التخزين).
   3) لا يوجد أي اتصال بالشبكة. البيانات على الجهاز فقط.
   ============================================================ */

(function () {
  'use strict';

  /* ==========================================================
     ثوابت وإعدادات
     ========================================================== */
  /* رقم نسخة الواجهة. ارفعه مع كل نشر، وخلّيه مطابقاً لـ CACHE_VERSION
     في sw.js حتى تكشف الشارة على الرئيسية أي كاش قديم. */
  const APP_VERSION = '2.3.0';

  /* ==========================================================
     طبقة كشف المنصة (iOS / تطبيق مثبّت)
     ==========================================================
     سفاري على iOS بيختلف عن كروم في أربع نقاط بتكسر التطبيق:
       ١. مفيش beforeinstallprompt → مفيش زر تثبيت.
       ٢. خاصية download في <a> متجاهَلة → التصدير ما بينزّلش.
       ٣. overflow:hidden على body ما بيقفلش التمرير.
       ٤. الكيبورد ما بيقصّرش الـ viewport → بيغطي أزرار النافذة.
     بنكشف المنصة مرة واحدة ونعلّم <html> عشان CSS والمنطق يتفرّعوا.
     ملاحظة: آيباد iPadOS بيدّعي إنه ماك، فبنكشفه بوجود لمس مع منصة MacIntel.
  */
  const UA = navigator.userAgent || '';
  const IS_IOS = /iPad|iPhone|iPod/.test(UA) ||
                 (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const IS_SAFARI = IS_IOS && !/CriOS|FxiOS|EdgiOS|OPiOS/.test(UA);
  /* navigator.standalone هو المصدر الموثوق على iOS؛ display-mode متأخر الدعم */
  const IS_STANDALONE = window.navigator.standalone === true ||
                        window.matchMedia('(display-mode: standalone)').matches ||
                        window.matchMedia('(display-mode: fullscreen)').matches;

  document.documentElement.classList.toggle('is-ios', IS_IOS);
  document.documentElement.classList.toggle('is-standalone', IS_STANDALONE);

  /* تفعيل خطوط جوجل بعد التحميل. كان الكود ده inline في HTML،
     وسياسة CSP بتمنع تنفيذ أي سكربت مضمّن، فالخطوط ما كانتش بتشتغل أصلاً. */
  window.addEventListener('load', () => {
    document.querySelectorAll('link[data-font-swap]').forEach(l => { l.media = 'all'; });
  });

  /* مفتاح التخزين لم يتغيّر رغم تغيّر البنية، لأن الترقية تتم داخلياً
     في reconcile(). تغيير المفتاح كان هيخلّي المستخدمين القدامى يفتحوا
     التطبيق فيلاقوه فاضي — وده أسوأ سيناريو ممكن في تطبيق مالي. */
  const DB_KEY = 'shatably.db.v1';
  const SNAPSHOT_KEY = 'shatably.snapshot.v1';
  const SCHEMA_VERSION = 2;
  const UNDO_MS = 7000;
  const BACKUP_STALE_DAYS = 7;

  /* حدود شعار الشركة: الصورة بتتخزّن كـ data URL جوّه نفس مفتاح
     localStorage المحدود بـ ٥ ميجابايت تقريباً، وبتتكتب مع كل تعديل.
     فبنصغّرها إجبارياً بدل ما نثق إن المستخدم هيرفع صورة صغيرة. */
  const LOGO_MAX_PX = 320;
  const LOGO_MAX_BYTES = 140 * 1024;

  const PALETTE = [
    '#17A673', '#E9B949', '#4C8DFF', '#E5484D', '#9B6BE8', '#F2872E',
    '#26B6C4', '#EC5F9E', '#8DBF3F', '#A97155', '#5C6BC0', '#8A94A6'
  ];

  /* أيقونات البنود: الهوية الثابتة للبند. اللون وحده لا يكفي —
     الألوان تتكرر بعد البند الثاني عشر، وجزء من المستخدمين لا يميز
     الأحمر عن الأخضر أصلاً. */
  const ICONS = [
    'c-pipe', 'c-bolt', 'c-roller', 'c-tiles', 'c-brick', 'c-door',
    'c-window', 'c-bath', 'c-hammer', 'c-lamp', 'c-ac', 'c-glass',
    'c-truck', 'c-cement', 'c-key', 'c-money', 'c-tools'
  ];

  /** استنتاج أيقونة مناسبة من اسم البند، للبنود القديمة والافتراضية */
  const ICON_HINTS = [
    ['c-pipe', ['سباك', 'مياه', 'صرف', 'مواسير']],
    ['c-bolt', ['كهرب', 'تأسيس كهرباء']],
    ['c-lamp', ['إنارة', 'انارة', 'نجف', 'لمبات']],
    ['c-roller', ['نقاش', 'دهان', 'بوي', 'ورق حائط']],
    ['c-tiles', ['سيراميك', 'بلاط', 'رخام', 'أرضيات', 'ارضيات', 'باركيه']],
    ['c-brick', ['محارة', 'مباني', 'طوب', 'بياض', 'جبس']],
    ['c-cement', ['أسمنت', 'اسمنت', 'رمل', 'زلط', 'حديد']],
    ['c-door', ['نجار', 'خشب', 'باب', 'أبواب', 'ابواب', 'مطبخ']],
    ['c-window', ['ألوم', 'الوم', 'شباك', 'شبابيك', 'نوافذ', 'سيكوريت']],
    ['c-bath', ['حمام', 'أطقم', 'اطقم', 'صحي', 'خلاط']],
    ['c-ac', ['تكييف', 'تبريد', 'شفاط']],
    ['c-glass', ['زجاج', 'مراي', 'مرآة']],
    ['c-truck', ['نقل', 'شحن', 'عربية', 'ونش']],
    ['c-key', ['تسليم', 'مفتاح', 'استلام']],
    ['c-money', ['نثري', 'رسوم', 'إكرامية', 'اكرامية', 'متنوع']]
  ];

  function guessIcon(name) {
    const n = String(name || '').toLowerCase();
    for (let i = 0; i < ICON_HINTS.length; i++) {
      const hit = ICON_HINTS[i][1].some(k => n.indexOf(k) !== -1);
      if (hit) return ICON_HINTS[i][0];
    }
    return 'c-tools';
  }

  /** شارة البند: أيقونة داخل مربع بلون البند — تُستخدم في كل الشاشات */
  function catBadge(cat, cls) {
    const c = cat || { color: '#8A94A6', icon: 'c-tools' };
    return '<span class="cat-badge ' + (cls || '') + '" style="background:' + escapeHtml(c.color) + '">' +
      '<svg class="ic" aria-hidden="true"><use href="#' + escapeHtml(c.icon || 'c-tools') + '" xlink:href="#' + escapeHtml(c.icon || 'c-tools') + '"></use></svg></span>';
  }

  const DEFAULT_CATEGORIES = [
    { name: 'سباكة', color: '#4C8DFF', icon: 'c-pipe' },
    { name: 'كهرباء', color: '#E9B949', icon: 'c-bolt' },
    { name: 'محارة وأسمنت', color: '#8A94A6', icon: 'c-brick' },
    { name: 'سيراميك ورخام', color: '#26B6C4', icon: 'c-tiles' },
    { name: 'نقاشة', color: '#9B6BE8', icon: 'c-roller' },
    { name: 'نجارة وأبواب', color: '#F2872E', icon: 'c-door' },
    { name: 'ألوميتال', color: '#17A673', icon: 'c-window' },
    { name: 'أطقم حمامات ومطبخ', color: '#E5484D', icon: 'c-bath' }
  ];

  const TYPE_LABELS = { materials: 'خامات ومواد', labor: 'مصنعية وأيدي عاملة' };

  /* ==========================================================
     أدوات مساعدة عامة
     ========================================================== */
  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));

  /**
   * معرّف فريد. نستخدم crypto.randomUUID لأن Math.random قابل للتصادم
   * لو التطبيق اتفتح على أكتر من جهاز ثم اتدمجت النسخ الاحتياطية.
   */
  function uid(prefix) {
    if (self.crypto && self.crypto.randomUUID) return prefix + '_' + self.crypto.randomUUID();
    if (self.crypto && self.crypto.getRandomValues) {
      const b = self.crypto.getRandomValues(new Uint8Array(9));
      return prefix + '_' + Array.from(b).map(x => x.toString(16).padStart(2, '0')).join('');
    }
    return prefix + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  }

  /** تاريخ اليوم بالتوقيت المحلي بصيغة YYYY-MM-DD (تفادياً لانزياح UTC) */
  function todayISO(d) {
    const t = d ? new Date(d) : new Date();
    const off = t.getTimezoneOffset() * 60000;
    return new Date(t.getTime() - off).toISOString().slice(0, 10);
  }

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  /* ---------------------- الأرقام والمبالغ ---------------------- */

  /**
   * يحوّل نصاً كتبه المستخدم إلى رقم.
   * يدعم الأرقام العربية (٠١٢) والفارسية (۰۱۲) والفاصلة العربية (٫)
   * وفواصل الآلاف، لأن لوحات المفاتيح العربية شائعة على الموبايل.
   */
  function normalizeDigits(input) {
    if (input == null) return '';
    const ar = '٠١٢٣٤٥٦٧٨٩';
    const fa = '۰۱۲۳۴۵۶۷۸۹';
    return String(input).trim()
      .replace(/[٠-٩]/g, ch => String(ar.indexOf(ch)))
      .replace(/[۰-۹]/g, ch => String(fa.indexOf(ch)))
      .replace(/٫/g, '.')            // الفاصلة العشرية العربية
      .replace(/[٬،]/g, ',')          // فاصل الآلاف العربي
      .replace(/[\s\u00A0]/g, '');    // مسافات عادية وغير قابلة للكسر
  }

  /**
   * يرجع المبلغ بالقروش أو null لو غير صالح.
   * الفاصلة اللاتينية ملتبسة: "1,250" آلاف بينما "12,5" عُشرية.
   * القاعدة: آخر فاصل يظهر هو العشري، وأي فاصل يتبعه ٣ أرقام بالضبط
   * يُعامل كفاصل آلاف. وأي حرف غير متوقع يرفض الإدخال بدل تخمينه،
   * لأن التخمين الصامت في تطبيق مالي أخطر من رسالة خطأ واضحة.
   */
  function parseAmountToMinor(input) {
    let s = normalizeDigits(input);
    if (!s) return null;
    if (/[^0-9.,]/.test(s)) return null; // يشمل رفض الإشارة السالبة والحروف

    const lastDot = s.lastIndexOf('.');
    const lastComma = s.lastIndexOf(',');
    const dots = (s.match(/\./g) || []).length;
    const commas = (s.match(/,/g) || []).length;

    if (lastDot !== -1 && lastComma !== -1) {
      if (lastDot > lastComma) s = s.replace(/,/g, '');                  // 1,250.75
      else s = s.replace(/\./g, '').replace(',', '.');                   // 1.250,75
    } else if (lastComma !== -1) {
      const after = s.length - lastComma - 1;
      if (commas > 1 || after === 3) s = s.replace(/,/g, '');            // 1,250 / 1,250,000
      else if (after >= 1 && after <= 2) s = s.replace(',', '.');        // 12,5
      else return null;                                                  // 1,2345 غير مفهومة
    } else if (dots > 1) {
      const after = s.length - lastDot - 1;
      if (after === 3) s = s.replace(/\./g, '');                         // 1.250.000
      else return null;
    }

    if (!/^(\d+(\.\d*)?|\.\d+)$/.test(s)) return null;
    const n = Number(s);
    if (!isFinite(n) || n <= 0) return null; // الصفر والسالب مرفوضان
    if (n > 1e9) return null;                // سقف يمنع الأخطاء المطبعية الكارثية
    return Math.round(n * 100);
  }

  const moneyFmt = new Intl.NumberFormat('ar-EG-u-nu-latn', {
    minimumFractionDigits: 2, maximumFractionDigits: 2
  });
  const intFmt = new Intl.NumberFormat('ar-EG-u-nu-latn', { maximumFractionDigits: 0 });

  /** صياغة مبلغ بالقروش إلى نص معروض مع رمز العملة */
  function fmtMoney(minor, withCurrency) {
    const sign = minor < 0 ? '-' : '';
    const txt = moneyFmt.format(Math.abs(minor) / 100);
    return sign + txt + (withCurrency === false ? '' : ' ' + db.settings.currency);
  }

  const dateFmt = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { day: '2-digit', month: 'long', year: 'numeric' });

  /**
   * صيغة رقمية موحّدة للمستندات المطبوعة: dd/mm/yyyy.
   * أربع خانات للسنة وليس اثنتين: المستند المالي بيتأرشف لسنين،
   * و«05» ممكن تبقى ٢٠٠٥ أو ٢٠٢٥ عند المراجعة بعد سنة.
   * الأرقام لاتينية دايماً حتى في الواجهة العربية، لأن الجداول
   * بتتقرأ بالمسطرة والعين وأرقام مختلطة بتبوّظ المحاذاة.
   */
  function fmtDatePrint(iso) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(iso || ''))) return '—';
    const p = String(iso).split('-');
    return p[2] + '/' + p[1] + '/' + p[0];
  }

  /** التاريخ الكامل دايماً — للشاشة، حيث «اليوم» و«أمس» بلا معنى */
  function fmtDateAbs(iso) {
    if (!iso) return '—';
    const parts = String(iso).split('-');
    const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
    return isNaN(d.getTime()) ? '—' : dateFmt.format(d);
  }

  function fmtDate(iso) {
    if (!iso) return '—';
    const parts = String(iso).split('-');
    const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
    if (isNaN(d.getTime())) return '—';
    const t = todayISO();
    if (iso === t) return 'اليوم';
    const yst = new Date(); yst.setDate(yst.getDate() - 1);
    if (iso === todayISO(yst)) return 'أمس';
    return dateFmt.format(d);
  }

  /* ==========================================================
     طبقة التخزين
     ========================================================== */

  /* ----------------------------------------------------------
     بنية البيانات (schemaVersion 2)
     ----------------------------------------------------------
     db = {
       projects: [ { id, name, ..., inflows: [], expenses: [] } ],
       activeProjectId,
       categories: [],            // مشتركة بين كل المشاريع
       settings, company, meta
     }

     قرار معماري: البنود (categories) مشتركة وليست داخل كل مشروع.
     السبب: أهم فايدة من تعدد المشاريع هي المقارنة بينها — «السباكة
     كلّفت كام في شقة المعادي مقابل شقة الشيخ زايد؟» — والمقارنة دي
     مستحيلة لو كل مشروع له بنود بمعرّفات مختلفة. الثمن: تعديل اسم بند
     أو لونه بيأثر على تقارير كل المشاريع، وده مقبول لأن الاسم وصف
     وليس رقماً، والأرقام محفوظة داخل كل عملية صرف على حدة.
  */

  function defaultCompany() {
    return { name: '', logo: '', phone: '' };
  }

  function defaultSettings() {
    return {
      theme: 'auto', currency: 'ج.م', encryptBackups: false,
      /* افتح على شاشة المشاريع دايماً حتى لو عندك مشروع واحد */
      alwaysStartOnProjects: false
    };
  }

  /** مشروع جديد فاضي */
  function makeProject(seed) {
    const s = seed || {};
    return {
      id: uid('prj'),
      name: String(s.name || '').trim().slice(0, 60) || 'مشروع بدون اسم',
      client: String(s.client || '').slice(0, 60),
      location: String(s.location || '').slice(0, 80),
      notes: String(s.notes || '').slice(0, 300),
      startDate: /^\d{4}-\d{2}-\d{2}$/.test(s.startDate || '') ? s.startDate : todayISO(),
      color: /^#[0-9a-fA-F]{6}$/.test(s.color || '') ? s.color : PALETTE[0],
      status: 'active',
      closedAt: null,
      closingNote: '',
      closing: null,          // لقطة الأرقام لحظة التصفية
      createdAt: Date.now(),
      updatedAt: Date.now(),
      inflows: [],
      expenses: []
    };
  }

  function defaultDb() {
    return {
      schemaVersion: SCHEMA_VERSION,
      projects: [],
      activeProjectId: null,
      categories: DEFAULT_CATEGORIES.map(c => ({
        id: uid('cat'), name: c.name, color: c.color, icon: c.icon, archived: false, createdAt: Date.now()
      })),
      settings: defaultSettings(),
      company: defaultCompany(),
      meta: { lastBackupAt: null, createdAt: Date.now() }
    };
  }

  /* ---------------------- تنظيف السجلات ---------------------- */

  function cleanExpenses(list, validCatIds, fallbackFn) {
    return (Array.isArray(list) ? list : []).filter(e => e && e.id).map(e => {
      const amount = Number.isFinite(e.amountMinor) ? Math.round(e.amountMinor) : 0;
      const catId = validCatIds.has(e.categoryId) ? e.categoryId : fallbackFn();
      return {
        id: String(e.id),
        amountMinor: Math.max(0, amount),
        categoryId: catId,
        type: e.type === 'labor' ? 'labor' : 'materials',
        payee: String(e.payee || '').slice(0, 80),
        date: /^\d{4}-\d{2}-\d{2}$/.test(e.date || '') ? e.date : todayISO(),
        notes: String(e.notes || '').slice(0, 500),
        createdAt: e.createdAt || Date.now(),
        updatedAt: e.updatedAt || e.createdAt || Date.now()
      };
    });
  }

  function cleanInflows(list) {
    return (Array.isArray(list) ? list : []).filter(i => i && i.id).map(i => ({
      id: String(i.id),
      amountMinor: Math.max(0, Number.isFinite(i.amountMinor) ? Math.round(i.amountMinor) : 0),
      date: /^\d{4}-\d{2}-\d{2}$/.test(i.date || '') ? i.date : todayISO(),
      source: String(i.source || '').slice(0, 80),
      notes: String(i.notes || '').slice(0, 300),
      createdAt: i.createdAt || Date.now(),
      updatedAt: i.updatedAt || i.createdAt || Date.now()
    }));
  }

  /** تنظيف وتصحيح البيانات بعد التحميل أو الاستيراد + ترقية النسخة القديمة */
  function reconcile(data) {
    const src = data && typeof data === 'object' ? data : {};
    const out = defaultDb();
    out.schemaVersion = SCHEMA_VERSION;
    out.settings = Object.assign(defaultSettings(), src.settings || {});
    out.company = Object.assign(defaultCompany(), src.company || {});
    out.meta = Object.assign({ lastBackupAt: null, createdAt: Date.now() }, src.meta || {});
    out.categories = Array.isArray(src.categories) ? src.categories : [];

    /* الشعار: نرفض أي قيمة مش data URL لصورة، ونرفض الأحجام الكبيرة.
       ملف نسخة احتياطية معدّل يدوياً ممكن يحقن هنا نص عشوائي. */
    const logo = String(out.company.logo || '');
    out.company.logo = /^data:image\/(png|jpeg|webp);base64,/.test(logo) && logo.length <= LOGO_MAX_BYTES * 1.4
      ? logo : '';
    out.company.name = String(out.company.name || '').slice(0, 60);
    out.company.phone = String(out.company.phone || '').slice(0, 40);
    out.settings.currency = String(out.settings.currency || 'ج.م').slice(0, 8) || 'ج.م';

    out.categories = out.categories
      .filter(c => c && c.id && typeof c.name === 'string')
      .map(c => ({
        id: String(c.id), name: String(c.name).trim().slice(0, 40),
        color: /^#[0-9a-fA-F]{6}$/.test(c.color || '') ? c.color : PALETTE[0],
        // البنود المحفوظة قبل هذا التحديث ليس لها أيقونة، فنستنتجها من الاسم
        icon: ICONS.indexOf(c.icon) !== -1 ? c.icon : guessIcon(c.name),
        archived: !!c.archived, createdAt: c.createdAt || Date.now()
      }));

    const ids = new Set(out.categories.map(c => c.id));

    /** أي مصروف ببند محذوف يُنقل إلى بند احتياطي بدل أن يختفي من الحسابات */
    function fallbackCategoryId() {
      let f = out.categories.find(c => c.name === 'بنود غير مصنّفة');
      if (!f) {
        f = { id: uid('cat'), name: 'بنود غير مصنّفة', color: '#8A94A6', icon: 'c-tools', archived: false, createdAt: Date.now() };
        out.categories.push(f);
        ids.add(f.id);
      }
      return f.id;
    }

    /* ترقية من النسخة الأولى: البيانات كانت مسطّحة لمشروع واحد.
       بنلفّها في مشروع واحد بنفس اسم المشروع القديم من الإعدادات.
       ده أخطر جزء في التحديث كله — لو فشل، المستخدم بيفتح التطبيق
       فيلاقي بياناته اختفت، فبنتعامل مع كل الحالات صراحةً. */
    let rawProjects = Array.isArray(src.projects) ? src.projects : null;
    if (!rawProjects) {
      const legacyExp = Array.isArray(src.expenses) ? src.expenses : [];
      const legacyInf = Array.isArray(src.inflows) ? src.inflows : [];
      const legacyName = String((src.settings && src.settings.projectName) || '').trim();
      if (legacyExp.length || legacyInf.length || legacyName) {
        rawProjects = [{
          id: uid('prj'),
          name: legacyName || 'مشروعي الأول',
          startDate: (src.meta && src.meta.createdAt) ? todayISO(new Date(src.meta.createdAt)) : todayISO(),
          createdAt: (src.meta && src.meta.createdAt) || Date.now(),
          expenses: legacyExp,
          inflows: legacyInf
        }];
      } else {
        rawProjects = [];
      }
    }

    const usedNames = new Set();
    out.projects = rawProjects.filter(p => p && typeof p === 'object').map(p => {
      const base = makeProject({
        name: p.name, client: p.client, location: p.location,
        notes: p.notes, startDate: p.startDate, color: p.color
      });
      base.id = p.id ? String(p.id) : base.id;
      base.status = p.status === 'archived' ? 'archived' : 'active';
      base.closedAt = Number.isFinite(p.closedAt) ? p.closedAt : null;
      base.closingNote = String(p.closingNote || '').slice(0, 300);
      base.createdAt = p.createdAt || Date.now();
      base.updatedAt = p.updatedAt || base.createdAt;
      base.expenses = cleanExpenses(p.expenses, ids, fallbackCategoryId);
      base.inflows = cleanInflows(p.inflows);
      base.closing = (p.closing && typeof p.closing === 'object') ? {
        inflows: Math.round(Number(p.closing.inflows) || 0),
        expenses: Math.round(Number(p.closing.expenses) || 0),
        balance: Math.round(Number(p.closing.balance) || 0)
      } : null;
      // مشروع مؤرشف بدون لقطة تصفية (ملف قديم أو معدّل): نحسبها من سجلاته
      if (base.status === 'archived' && !base.closing) {
        const inf = base.inflows.reduce((a, x) => a + x.amountMinor, 0);
        const exp = base.expenses.reduce((a, x) => a + x.amountMinor, 0);
        base.closing = { inflows: inf, expenses: exp, balance: inf - exp };
        if (!base.closedAt) base.closedAt = base.updatedAt;
      }
      // منع تكرار الاسم حتى لا يختلط المشروعان على المستخدم في القوائم
      let name = base.name, n = 2;
      while (usedNames.has(name.toLowerCase())) { name = base.name + ' (' + n + ')'; n++; }
      base.name = name;
      usedNames.add(name.toLowerCase());
      return base;
    });

    // معرّفات مكرّرة بين مشروعين تخرّب التنقل: نعيد توليدها
    const seen = new Set();
    out.projects.forEach(p => {
      while (seen.has(p.id)) p.id = uid('prj');
      seen.add(p.id);
    });

    const wanted = src.activeProjectId ? String(src.activeProjectId) : null;
    out.activeProjectId = out.projects.some(p => p.id === wanted)
      ? wanted
      : (out.projects.length ? out.projects[0].id : null);

    return out;
  }

  /* بيتحوّل true لو فتح التطبيق ومفيش أي بيانات محفوظة. على iOS ده
     مش دايماً «مستخدم جديد» — ممكن يكون سفاري مسح التخزين، فبنسأل
     المرآة في IndexedDB قبل ما نسلّم إن الجهاز فاضي فعلاً. */
  let bootedEmpty = false;

  function loadDb() {
    let raw = null;
    try { raw = localStorage.getItem(DB_KEY); } catch (err) { raw = null; }
    if (!raw) { bootedEmpty = true; return defaultDb(); }
    try {
      return reconcile(JSON.parse(raw));
    } catch (err) {
      // الملف تالف: نحتفظ به جانباً بدل مسحه، وننبّه المستخدم
      try { localStorage.setItem(DB_KEY + '.corrupt.' + Date.now(), raw); } catch (e) {}
      setTimeout(() => toast('البيانات المحفوظة كانت تالفة فبدأنا من جديد. راجع النسخة الاحتياطية.', 'error', 9000), 800);
      return defaultDb();
    }
  }

  /**
   * الملفات التالفة كنا بنحتفظ بيها للأبد، وده تسريب لمساحة التخزين
   * في تطبيق أصلاً محدود بحوالي ٥ ميجابايت. نبقي على أحدث نسخة فقط.
   */
  (function pruneCorruptBackups() {
    try {
      const keys = Object.keys(localStorage).filter(k => k.indexOf(DB_KEY + '.corrupt.') === 0).sort();
      keys.slice(0, -1).forEach(k => localStorage.removeItem(k));
    } catch (err) { /* تجاهل */ }
  })();

  let db = loadDb();

  /* ==========================================================
     الوصول للمشروع النشط
     ==========================================================
     كل الشاشات المالية بتقرأ من مشروع واحد. بدل ما نكتب فحص
     "هل فيه مشروع؟" في مية مكان، بنرجّع مشروعاً فاضياً مجمّداً
     لما ميكونش فيه مشروع مختار، فالواجهة ترسم أصفاراً بدل ما تنهار.
  */
  const NULL_PROJECT = Object.freeze({
    id: null, name: '', client: '', location: '', notes: '',
    startDate: null, color: '#8A94A6', status: 'active',
    closedAt: null, closingNote: '', closing: null,
    createdAt: 0, updatedAt: 0,
    inflows: Object.freeze([]), expenses: Object.freeze([])
  });

  const projectById = id => db.projects.find(p => p.id === id) || null;

  /** المشروع النشط، أو كائن فاضي آمن للقراءة فقط */
  function pj() {
    return projectById(db.activeProjectId) || NULL_PROJECT;
  }

  /** نفس المشروع لكن من نسخة قاعدة البيانات الممرّرة داخل commit */
  function pjIn(d) {
    return d.projects.find(p => p.id === d.activeProjectId) || null;
  }

  const hasProject = () => !!projectById(db.activeProjectId);

  /** المشروع المؤرشف للقراءة فقط: أي تعديل عليه يغيّر تقريراً مقفولاً */
  const isLocked = () => pj().status === 'archived';

  /**
   * حارس عام: يمنع أي تعديل مالي على مشروع مؤرشف أو غير موجود.
   * السبب المالي: بعد التصفية بيكون الرقم اتسلّم للعميل أو اتقفل في
   * الحسابات، وتعديله بأثر رجعي معناه إن التقرير المطبوع بقى كذب.
   */
  function ensureEditable() {
    if (!hasProject()) {
      toast('اختر مشروعاً أولاً من شاشة المشاريع.', 'error', 4000);
      goto('projects');
      return false;
    }
    if (isLocked()) {
      toast('المشروع مؤرشف (مقفول). افتحه من شاشة المشاريع عشان تعدّل.', 'error', 5000);
      return false;
    }
    return true;
  }

  /* ==========================================================
     نسخة مرآة في IndexedDB
     ==========================================================
     ليه؟ localStorage هو أول ما بيمسحه iOS تحت ضغط المساحة، وأضعف
     أنواع التخزين عمراً في سفاري. IndexedDB أقوى قليلاً وبيتعامل معه
     النظام كتخزين «حقيقي» خصوصاً بعد navigator.storage.persist().
     المرآة مش بديل عن النسخة الاحتياطية — هي شبكة أمان تانية بس:
     لو localStorage اتفضّى واللي في IndexedDB سليم، بنعرض على المستخدم
     استرجاعه بدل ما يفتح التطبيق يلاقيه فاضي.
     قرار معماري اتخذته: الكتابة غير متزامنة ومؤجَّلة (debounce) عشان
     ما تبطّأش الحفظ الأساسي، والقراءة بتتم مرة واحدة عند الإقلاع.
  */
  const IDB_NAME = 'shatably-mirror';
  const IDB_STORE = 'kv';

  function idbOpen() {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) return reject(new Error('no idb'));
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(IDB_STORE)) req.result.createObjectStore(IDB_STORE);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  function idbSet(key, value) {
    return idbOpen().then(dbx => new Promise((resolve, reject) => {
      const tx = dbx.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(value, key);
      tx.oncomplete = () => { dbx.close(); resolve(true); };
      tx.onerror = () => { dbx.close(); reject(tx.error); };
    }));
  }

  function idbGet(key) {
    return idbOpen().then(dbx => new Promise((resolve, reject) => {
      const tx = dbx.transaction(IDB_STORE, 'readonly');
      const rq = tx.objectStore(IDB_STORE).get(key);
      rq.onsuccess = () => { const v = rq.result; dbx.close(); resolve(v); };
      rq.onerror = () => { dbx.close(); reject(rq.error); };
    }));
  }

  let mirrorTimer = null;
  function mirror(data) {
    clearTimeout(mirrorTimer);
    mirrorTimer = setTimeout(() => {
      idbSet(DB_KEY, { at: Date.now(), version: SCHEMA_VERSION, data: data })
        .catch(() => { /* المرآة اختيارية: فشلها ما يعطّلش التطبيق */ });
    }, 700);
  }

  function persist(data) {
    try {
      localStorage.setItem(DB_KEY, JSON.stringify(data));
      mirror(data);
      return true;
    } catch (err) {
      /* لو localStorage امتلأ أو اتقفل (الوضع الخاص في سفاري)،
         على الأقل نحاول ننقذ البيانات في IndexedDB قبل ما نبلّغ بالفشل. */
      mirror(data);
      toast('مساحة التخزين ممتلئة، التعديل لم يُحفظ. صدّر نسخة احتياطية وامسح بيانات قديمة.', 'error', 9000);
      return false;
    }
  }

  /**
   * ينفّذ تعديلاً على البيانات بأمان:
   * نسخة احتياطية في الذاكرة → تعديل → حفظ → إرجاع الحالة لو فشل الحفظ.
   */
  function commit(mutator) {
    const backup = JSON.stringify(db);
    try {
      mutator(db);
    } catch (err) {
      db = JSON.parse(backup);
      toast('حصلت مشكلة أثناء التعديل ولم يتم حفظ أي تغيير.', 'error');
      return false;
    }
    if (!persist(db)) {
      db = JSON.parse(backup);
      renderAll();
      return false;
    }
    renderAll();
    return true;
  }

  /** لقطة أمان قبل أي عملية مدمّرة (استيراد بالاستبدال / مسح شامل) */
  function takeSnapshot() {
    try {
      localStorage.setItem(SNAPSHOT_KEY, JSON.stringify({ at: Date.now(), data: db }));
    } catch (err) { /* لو المساحة ضيقة نكمل بدون لقطة */ }
  }

  /* ==========================================================
     الحسابات المالية
     ========================================================== */
  const sumMinor = arr => arr.reduce((acc, x) => acc + (x.amountMinor || 0), 0);

  /** إجماليات مشروع بعينه (الافتراضي: المشروع النشط) */
  function totalsOf(p) {
    const inflows = sumMinor(p.inflows);
    const expenses = sumMinor(p.expenses);
    const materials = sumMinor(p.expenses.filter(e => e.type === 'materials'));
    const labor = expenses - materials;
    let pct = 0;
    if (inflows > 0) pct = (expenses / inflows) * 100;
    else if (expenses > 0) pct = 100;
    return { inflows, expenses, balance: inflows - expenses, materials, labor, pct };
  }

  function totals() {
    const inflows = sumMinor(pj().inflows);
    const expenses = sumMinor(pj().expenses);
    const materials = sumMinor(pj().expenses.filter(e => e.type === 'materials'));
    const labor = expenses - materials;
    // نسبة الاستهلاك: لو مفيش ميزانية أصلاً وفيه صرف، فده تجاوز كامل
    let pct = 0;
    if (inflows > 0) pct = (expenses / inflows) * 100;
    else if (expenses > 0) pct = 100;
    return { inflows, expenses, balance: inflows - expenses, materials, labor, pct };
  }

  /**
   * إحصاء البنود. scope='project' للمشروع النشط (التقارير)،
   * و'all' لكل المشاريع (شاشة إدارة البنود، عشان قرار الحذف يكون
   * مبنياً على الاستخدام الحقيقي مش على مشروع واحد).
   */
  function categoryStats(scope) {
    const map = new Map();
    db.categories.forEach(c => map.set(c.id, { cat: c, total: 0, count: 0 }));
    const lists = scope === 'all' ? db.projects.map(p => p.expenses) : [pj().expenses];
    lists.forEach(list => list.forEach(e => {
      const row = map.get(e.categoryId);
      if (row) { row.total += e.amountMinor; row.count += 1; }
    }));
    return Array.from(map.values());
  }

  /** عدد مرات استخدام بند في كل المشاريع — أساس قرار الحذف */
  function categoryUsage(catId) {
    let count = 0, projects = 0;
    db.projects.forEach(p => {
      const n = p.expenses.filter(e => e.categoryId === catId).length;
      if (n) { count += n; projects++; }
    });
    return { count: count, projects: projects };
  }

  const catById = id => db.categories.find(c => c.id === id) || null;

  /* ----------------------------------------------------------
     الفترة الزمنية
     ----------------------------------------------------------
     ملاحظة مالية مقصودة: الفلتر الزمني يُطبَّق على التحليل فقط
     (توزيع البنود، الاتجاه، المستلمون). أما الميزانية والمتبقي
     فتبقى تراكمية، لأن "المتبقي من الميزانية لشهر مارس" رقم
     بلا معنى — الميزانية لا تُقسَّم على الشهور.
  */
  const monthOf = iso => String(iso || '').slice(0, 7);

  const monthFmt = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { month: 'long', year: 'numeric' });
  const monthShortFmt = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { month: 'short' });

  function monthLabel(ym, short) {
    const p = String(ym).split('-');
    const d = new Date(Number(p[0]), Number(p[1]) - 1, 1);
    return (short ? monthShortFmt : monthFmt).format(d);
  }

  function periodExpenses() {
    if (ui.period === 'all') return pj().expenses;
    return pj().expenses.filter(e => monthOf(e.date) === ui.period);
  }

  /** كل الشهور التي بها حركة، من الأحدث للأقدم */
  function activeMonths() {
    const set = new Set(pj().expenses.map(e => monthOf(e.date)).filter(Boolean));
    return Array.from(set).sort().reverse();
  }

  /* ==========================================================
     حالة الواجهة
     ========================================================== */
  const ui = {
    view: 'dashboard',
    period: 'all', // 'all' أو 'YYYY-MM' — يخص قسم التحليل فقط
    search: '',
    filterCategory: 'all',
    filterType: 'all',
    /* نطاق تاريخ السجل. سلاسل ISO فاضية = بلا حد.
       المقارنة نصية مباشرة صحيحة لأن YYYY-MM-DD مرتّبة معجمياً. */
    filterFrom: '',
    filterTo: '',
    activeRange: 'all',   // أي اختصار مضيء حالياً
    pendingUndo: null
  };

  const modalStack = [];
  const modalHooks = {};
  let lastFocused = null;

  /**
   * اهتزاز قصير كتأكيد لمسي على أندرويد.
   * ملاحظة: كروم يتجاهله لو مفيش تفاعل مباشر من المستخدم، وده مقبول
   * لأننا بنستخدمه داخل معالجات النقر فقط.
   */
  function buzz(pattern) {
    try { if (navigator.vibrate) navigator.vibrate(pattern); } catch (err) { /* غير مدعوم */ }
  }

  /* ==========================================================
     التنبيهات (Toast) مع إمكانية التراجع
     ========================================================== */
  const toastHost = $('#toastHost');

  function toast(message, kind, timeout, action) {
    const el = document.createElement('div');
    el.className = 'toast toast-' + (kind || 'info');
    const iconId = kind === 'error' ? '#i-alert' : kind === 'success' ? '#i-check' : '#i-shield';
    el.innerHTML =
      '<svg class="ic ic-sm" aria-hidden="true"><use href="' + iconId + '" xlink:href="' + iconId + '"></use></svg>' +
      '<span class="toast-msg">' + escapeHtml(message) + '</span>';

    if (action) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'toast-action';
      btn.textContent = action.label;
      btn.addEventListener('click', () => { action.onClick(); dismiss(); });
      el.appendChild(btn);
    }

    let timer = null;
    function dismiss() {
      if (timer) clearTimeout(timer);
      el.classList.add('is-out');
      setTimeout(() => el.remove(), 200);
    }
    toastHost.appendChild(el);
    timer = setTimeout(dismiss, timeout || 3800);
    return dismiss;
  }

  /**
   * حذف قابل للتراجع: نحفظ العنصر في الذاكرة ونعرض زر "تراجع".
   * أأمن بكثير من الحذف النهائي المباشر على شاشة موبايل.
   */
  function deleteWithUndo(label, restoreFn) {
    buzz([18, 40, 18]); // نبضتان: إشارة مختلفة عن الحفظ العادي
    toast(label + ' — تم الحذف', 'success', UNDO_MS, {
      label: 'تراجع',
      onClick: () => {
        commit(restoreFn);
        toast('تم استرجاع العنصر', 'success');
      }
    });
  }

  /* ==========================================================
     النوافذ المنبثقة
     ========================================================== */
  /* قفل تمرير الخلفية.
     overflow:hidden على body ما بيشتغلش على iOS إطلاقاً — الخلفية بتفضل
     تتمرّر تحت النافذة، والمستخدم بيرجع بعد الإغلاق يلاقي نفسه في مكان تاني.
     الحل الوحيد المضمون: نثبّت body مع الاحتفاظ بموضع التمرير واسترجاعه. */
  let lockedScrollY = 0;
  function lockScroll() {
    lockedScrollY = window.scrollY || window.pageYOffset || 0;
    document.body.style.top = (-lockedScrollY) + 'px';
    document.body.classList.add('is-modal-open');
  }
  function unlockScroll() {
    document.body.classList.remove('is-modal-open');
    document.body.style.top = '';
    window.scrollTo(0, lockedScrollY);
  }

  /* الكيبورد على iOS بيتراكب فوق الصفحة ولا بيقصّر الـ viewport،
     فأزرار «حفظ» في أسفل النافذة بتختفي تحته. visualViewport بيدينا
     الارتفاع الفعلي المرئي، فنحوّل الفرق إلى padding سفلي. */
  (function keyboardInset() {
    const vv = window.visualViewport;
    if (!vv) return;
    const apply = () => {
      const gap = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
      document.documentElement.style.setProperty('--kb-inset', (gap > 90 ? gap : 0) + 'px');
    };
    vv.addEventListener('resize', apply);
    vv.addEventListener('scroll', apply);
    apply();
  })();

  function openModal(id) {
    const el = document.getElementById(id);
    if (!el || !el.hidden) return;
    if (!modalStack.length) { lastFocused = document.activeElement; lockScroll(); }
    modalStack.push(id);
    el.hidden = false;
    // زر الرجوع في الأندرويد يقفل النافذة بدل ما يخرج من التطبيق
    history.pushState({ shatablyModal: id }, '');
    /* التركيز على حقل الإدخال الرئيسي مباشرة حتى تفتح لوحة الأرقام فوراً.
       بدون data-autofocus كان التركيز يقع على زر الإغلاق لأنه أسبق في ترتيب المستند. */
    const focusable = el.querySelector('[data-autofocus]') ||
      el.querySelector('input:not([type=hidden]), select, textarea, button');
    /* على iOS الكيبورد بيفتح فقط لو focus() اتنفّذ داخل نفس ضغطة المستخدم.
       أي setTimeout بيكسر «تفعيل المستخدم» فيفضل الحقل مركّزاً بدون كيبورد. */
    if (focusable) {
      if (IS_IOS) { try { focusable.focus({ preventScroll: true }); } catch (e) { focusable.focus(); } }
      else setTimeout(() => focusable.focus(), 120);
    }
  }

  function hideModal(id) {
    const el = document.getElementById(id);
    if (!el) return;
    el.hidden = true;
    if (!modalStack.length) unlockScroll();
    if (modalHooks[id]) { const fn = modalHooks[id]; delete modalHooks[id]; fn(); }
    if (!modalStack.length && lastFocused && lastFocused.focus) {
      lastFocused.focus();
      lastFocused = null;
    }
  }

  /** الطريق الوحيد للإغلاق: نرجع خطوة في التاريخ فيتولى popstate الإخفاء */
  function requestClose() {
    if (modalStack.length) history.back();
  }

  window.addEventListener('popstate', () => {
    if (modalStack.length) {
      hideModal(modalStack.pop());
      return;
    }
    syncViewFromHash();
  });

  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && modalStack.length) { e.preventDefault(); requestClose(); }
    // حبس التركيز داخل النافذة المفتوحة
    if (e.key === 'Tab' && modalStack.length) {
      const el = document.getElementById(modalStack[modalStack.length - 1]);
      const items = $$('a[href], button:not([disabled]), input:not([type=hidden]), select, textarea, [tabindex]:not([tabindex="-1"])', el)
        .filter(n => n.offsetParent !== null);
      if (!items.length) return;
      const first = items[0], last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  });

  document.addEventListener('click', e => {
    const closer = e.target.closest('[data-close]');
    if (closer) { e.preventDefault(); requestClose(); }
  });

  /** نافذة تأكيد عامة ترجع قيمة الزر المختار أو null عند الإلغاء */
  function confirmDialog(opts) {
    return new Promise(resolve => {
      let settled = false;
      const finish = v => { if (!settled) { settled = true; resolve(v); } };

      $('#confirmTitle').textContent = opts.title;
      $('#confirmMessage').textContent = opts.message;
      const host = $('#confirmActions');
      host.innerHTML = '';

      opts.actions.forEach(a => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'btn ' + (a.variant || 'btn-ghost');
        b.textContent = a.label;
        b.addEventListener('click', () => { finish(a.value); requestClose(); });
        host.appendChild(b);
      });

      modalHooks.modalConfirm = () => finish(null);
      openModal('modalConfirm');
    });
  }

  /* ==========================================================
     التنقل بين الشاشات
     ========================================================== */
  /* قرار تصميمي: «المشاريع» مش تبويب خامس في الشريط السفلي.
     خمسة تبويبات + زر الإضافة العائم على شاشة موبايل ٣٦٠ بكسل بتخلي
     كل هدف أصغر من ٤٤ بكسل (الحد الأدنى الآمن للمس). بدلها حطينا
     مبدّل المشروع في الترويسة نفسها، وهو مكانه الطبيعي لأنه سياق
     الشاشة كلها وليس وجهة منفصلة. */
  const VIEWS = ['projects', 'dashboard', 'log', 'inflows', 'settings'];

  /* الشاشات اللي مالهاش معنى من غير مشروع مفتوح */
  const PROJECT_VIEWS = ['dashboard', 'log', 'inflows'];

  function goto(view, opts) {
    if (VIEWS.indexOf(view) === -1) view = 'dashboard';
    // من غير مشروع مختار، أي شاشة مالية بتتحوّل لشاشة المشاريع
    if (!hasProject() && PROJECT_VIEWS.indexOf(view) !== -1) view = 'projects';

    ui.view = view;
    VIEWS.forEach(v => { $('#view-' + v).hidden = (v !== view); });
    $$('.tab').forEach(t => {
      const on = t.dataset.goto === view;
      t.classList.toggle('is-active', on);
      if (on) t.setAttribute('aria-current', 'page'); else t.removeAttribute('aria-current');
    });
    // زر الإضافة يختفي في المشاريع والدفعات والإعدادات، وفي المشروع المقفول
    const noFab = view === 'inflows' || view === 'settings' || view === 'projects' || isLocked() || !hasProject();
    $('#fabAdd').classList.toggle('is-hidden', noFab);
    if (location.hash !== '#/' + view) {
      if (opts && opts.replace) history.replaceState(history.state, '', '#/' + view);
      else location.hash = '#/' + view;
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function syncViewFromHash() {
    const v = (location.hash || '').replace('#/', '');
    goto(VIEWS.indexOf(v) !== -1 ? v : 'dashboard', { replace: true });
  }
  window.addEventListener('hashchange', syncViewFromHash);

  /* ==========================================================
     الرسم على الشاشة
     ========================================================== */

  function renderAll() {
    renderProjectChip();
    renderProjects();
    renderLockBanners();
    renderDashboard();
    renderCategoryOptions();
    renderLog();
    renderInflows();
    renderCategoryManager();
    renderSettings();
  }

  /* ==========================================================
     المشاريع
     ==========================================================
     شاشة المشاريع هي نقطة الدخول: كل شاشة تانية بتشتغل على
     المشروع النشط فقط. المشروع المؤرشف بيتعرض للقراءة فقط.
  */

  /** الشريحة في الترويسة: اسم المشروع الحالي + مدخل التبديل */
  function renderProjectChip() {
    const chip = $('#projectChip');
    const p = pj();
    const active = db.projects.filter(x => x.status === 'active').length;

    if (!hasProject()) {
      $('#projectChipName').textContent = 'اختر مشروعاً';
      $('#projectChipMeta').textContent = db.projects.length ? 'مفيش مشروع مفتوح' : 'ابدأ بإضافة مشروع';
      chip.classList.remove('is-locked');
      return;
    }
    $('#projectChipName').textContent = p.name;
    $('#projectChipMeta').textContent = p.status === 'archived'
      ? 'مؤرشف — للقراءة فقط'
      : (active > 1 ? intFmt.format(active) + ' مشاريع شغّالة — اضغط للتبديل' : (p.client || p.location || 'اضغط لإدارة المشاريع'));
    chip.classList.toggle('is-locked', p.status === 'archived');
  }

  /** شريط تنبيه ثابت أعلى الشاشات المالية لما المشروع يكون مقفولاً */
  function renderLockBanners() {
    const locked = hasProject() && isLocked();
    document.body.classList.toggle('is-project-locked', locked);
    $$('.lock-banner').forEach(b => { b.hidden = !locked; });
    $('#btnAddInflow').disabled = locked || !hasProject();
    const p = pj();
    if (locked) {
      $$('.lock-banner-text').forEach(el => {
        el.textContent = 'المشروع «' + p.name + '» اتصفّى وأُرشف بتاريخ ' +
          fmtDate(todayISO(new Date(p.closedAt || Date.now()))) + '. البيانات للقراءة والطباعة فقط.';
      });
    }
  }

  /** بطاقة مشروع واحدة في القائمة */
  function projectCard(p) {
    const t = totalsOf(p);
    const archived = p.status === 'archived';
    const isActive = p.id === db.activeProjectId;
    const pct = Math.min(t.pct, 100);
    const over = t.balance < 0;

    const meta = [p.client, p.location].filter(Boolean).join(' • ');
    const dates = archived
      ? 'صُفّي في ' + fmtDate(todayISO(new Date(p.closedAt || p.updatedAt)))
      : 'بدأ في ' + fmtDate(p.startDate);

    return '<li class="pcard' + (isActive ? ' is-current' : '') + (archived ? ' is-archived' : '') +
        '" data-project-id="' + escapeHtml(p.id) + '" style="--pcolor:' + escapeHtml(p.color) + '">' +
      '<button type="button" class="pcard-main" data-open-project="' + escapeHtml(p.id) + '">' +
        '<span class="pcard-head">' +
          '<span class="pcard-title">' + escapeHtml(p.name) + '</span>' +
          (isActive ? '<span class="chip chip-current">مفتوح</span>' : '') +
          (archived ? '<span class="chip chip-archived">مؤرشف</span>' : '') +
        '</span>' +
        (meta ? '<span class="pcard-meta">' + escapeHtml(meta) + '</span>' : '') +
        '<span class="pcard-meta">' + escapeHtml(dates) + ' • ' + intFmt.format(p.expenses.length) + ' عملية صرف</span>' +
        '<span class="pcard-figs">' +
          '<span class="pfig"><em>الدفعات</em><b>' + fmtMoney(t.inflows) + '</b></span>' +
          '<span class="pfig"><em>المصروف</em><b>' + fmtMoney(t.expenses) + '</b></span>' +
          '<span class="pfig ' + (over ? 'is-deficit' : 'is-balance') + '"><em>' +
            (over ? 'العجز' : 'المتبقي') + '</em><b>' + fmtMoney(Math.abs(t.balance)) + '</b></span>' +
        '</span>' +
        '<span class="pcard-progress"><span class="pcard-fill' + (t.pct > 100 ? ' is-over' : '') +
          '" style="width:' + pct.toFixed(1) + '%"></span></span>' +
      '</button>' +
      '<div class="pcard-actions">' +
        (archived
          ? '<button type="button" class="act" data-reopen-project="' + escapeHtml(p.id) + '" aria-label="إعادة فتح المشروع"><svg class="ic ic-sm" aria-hidden="true"><use href="#i-refresh" xlink:href="#i-refresh"></use></svg></button>'
          : '<button type="button" class="act" data-edit-project="' + escapeHtml(p.id) + '" aria-label="تعديل بيانات المشروع"><svg class="ic ic-sm" aria-hidden="true"><use href="#i-edit" xlink:href="#i-edit"></use></svg></button>' +
            '<button type="button" class="act" data-close-project="' + escapeHtml(p.id) + '" aria-label="تصفية الحساب وأرشفة المشروع"><svg class="ic ic-sm" aria-hidden="true"><use href="#i-box" xlink:href="#i-box"></use></svg></button>') +
        '<button type="button" class="act act-danger" data-del-project="' + escapeHtml(p.id) + '" aria-label="حذف المشروع"><svg class="ic ic-sm" aria-hidden="true"><use href="#i-trash" xlink:href="#i-trash"></use></svg></button>' +
      '</div>' +
    '</li>';
  }

  function renderProjects() {
    const active = db.projects.filter(p => p.status === 'active')
      .sort((a, b) => b.updatedAt - a.updatedAt);
    const archived = db.projects.filter(p => p.status === 'archived')
      .sort((a, b) => (b.closedAt || 0) - (a.closedAt || 0));

    $('#projectList').innerHTML = active.map(projectCard).join('');
    $('#archiveList').innerHTML = archived.map(projectCard).join('');

    $('#emptyProjects').hidden = active.length > 0;
    $('#archiveSection').hidden = archived.length === 0;
    $('#archiveCount').textContent = archived.length ? intFmt.format(archived.length) : '';

    // إجمالي محفظة المشاريع الشغّالة: رقم مفيد لمن يدير أكثر من موقع
    const sum = active.reduce((acc, p) => {
      const t = totalsOf(p);
      acc.inflows += t.inflows; acc.expenses += t.expenses;
      return acc;
    }, { inflows: 0, expenses: 0 });
    $('#portfolioInflows').textContent = fmtMoney(sum.inflows);
    $('#portfolioExpenses').textContent = fmtMoney(sum.expenses);
    $('#portfolioBalance').textContent = fmtMoney(Math.abs(sum.inflows - sum.expenses));
    $('#portfolioBalanceLabel').textContent = (sum.inflows - sum.expenses) < 0 ? 'إجمالي العجز' : 'إجمالي المتبقي';
    $('#portfolioCard').hidden = active.length < 2;
  }

  /** تبديل المشروع النشط + تصفير الفلاتر حتى لا تظهر نتائج فارغة بلا سبب */
  function switchProject(id) {
    const p = projectById(id);
    if (!p) return;
    if (p.id !== db.activeProjectId) {
      commit(d => { d.activeProjectId = id; });
      ui.period = 'all';
      ui.search = '';
      ui.filterCategory = 'all';
      ui.filterType = 'all';
      ui.filterFrom = ''; ui.filterTo = ''; ui.activeRange = 'all';
      const s = $('#searchInput'); if (s) s.value = '';
      syncRangeInputs();
      $$('[data-type-filter]').forEach(x => x.classList.toggle('is-active', x.dataset.typeFilter === 'all'));
      renderAll();
      buzz(14);
    }
    goto('dashboard');
  }

  /* ---------------------- نموذج المشروع ---------------------- */
  function renderProjectColors(color) {
    $('#projectColor').value = color;
    $('#projectColorSwatches').innerHTML = PALETTE.map(c =>
      '<button type="button" class="swatch' + (c === color ? ' is-active' : '') + '" data-pcolor="' + c +
      '" style="background:' + c + '" role="radio" aria-checked="' + (c === color) + '" aria-label="اللون ' + c + '"></button>'
    ).join('');
  }

  $('#projectColorSwatches').addEventListener('click', e => {
    const b = e.target.closest('[data-pcolor]');
    if (b) { renderProjectColors(b.dataset.pcolor); buzz(10); }
  });

  function openProjectModal(id) {
    $('#projectForm').reset();
    showError('projectName', 'errProjectName', '');

    if (id) {
      const p = projectById(id);
      if (!p) return;
      if (p.status === 'archived') {
        toast('المشروع مؤرشف. افتحه أولاً عشان تعدّل بياناته.', 'error', 4500);
        return;
      }
      $('#projectModalTitle').textContent = 'تعديل بيانات المشروع';
      $('#projectId').value = p.id;
      $('#projectName').value = p.name;
      $('#projectClient').value = p.client;
      $('#projectLocation').value = p.location;
      $('#projectStart').value = p.startDate;
      $('#projectNotes').value = p.notes;
      renderProjectColors(p.color);
    } else {
      $('#projectModalTitle').textContent = 'مشروع جديد';
      $('#projectId').value = '';
      $('#projectStart').value = todayISO();
      const used = new Set(db.projects.map(p => p.color));
      renderProjectColors(PALETTE.find(c => !used.has(c)) || PALETTE[db.projects.length % PALETTE.length]);
    }
    openModal('modalProject');
  }

  $('#projectForm').addEventListener('submit', e => {
    e.preventDefault();
    const name = $('#projectName').value.trim();
    const id = $('#projectId').value;

    if (!name) { showError('projectName', 'errProjectName', 'اكتب اسم المشروع.'); return; }
    // منع التكرار: اسمان متطابقان يخلّوا التبديل بين المشاريع لعبة تخمين
    if (db.projects.some(p => p.id !== id && p.name.trim().toLowerCase() === name.toLowerCase())) {
      showError('projectName', 'errProjectName', 'فيه مشروع بنفس الاسم بالفعل.');
      return;
    }
    showError('projectName', 'errProjectName', '');

    const payload = {
      name: name,
      client: $('#projectClient').value.trim().slice(0, 60),
      location: $('#projectLocation').value.trim().slice(0, 80),
      startDate: $('#projectStart').value || todayISO(),
      notes: $('#projectNotes').value.trim().slice(0, 300),
      color: $('#projectColor').value,
      updatedAt: Date.now()
    };

    let newId = null;
    const saved = commit(d => {
      if (id) {
        const p = d.projects.find(x => x.id === id);
        if (p) Object.assign(p, payload);
      } else {
        const fresh = Object.assign(makeProject(payload), payload);
        d.projects.push(fresh);
        d.activeProjectId = fresh.id;   // المشروع الجديد يفتح فوراً
        newId = fresh.id;
      }
    });

    if (saved) {
      requestClose();
      buzz(22);
      toast(id ? 'تم حفظ بيانات المشروع' : 'تم إنشاء المشروع وفتحه', 'success');
      if (newId) { renderAll(); goto('dashboard'); }
    }
  });

  /* ---------------------- تصفية الحساب والأرشفة ---------------------- */
  let closingTargetId = null;

  function openCloseModal(id) {
    const p = projectById(id);
    if (!p) return;
    const t = totalsOf(p);
    closingTargetId = id;

    $('#closeProjectName').textContent = p.name;
    $('#closeInflows').textContent = fmtMoney(t.inflows);
    $('#closeExpenses').textContent = fmtMoney(t.expenses);
    $('#closeBalance').textContent = fmtMoney(Math.abs(t.balance));
    $('#closeBalanceLabel').textContent = t.balance < 0 ? 'عجز غير مغطّى' : (t.balance > 0 ? 'فائض متبقٍ' : 'الحساب متوازن');

    /* التحذير الأهم: «تصفية الحساب» معناها إن الرصيد صفر. لو مش صفر
       بنقول للمستخدم الرقم صراحةً بدل ما نأرشف بصمت ونسيبه يكتشف بعدين. */
    const warn = $('#closeWarn');
    if (t.balance === 0) {
      warn.hidden = true;
    } else {
      warn.hidden = false;
      $('#closeWarnText').textContent = t.balance < 0
        ? 'المصروفات تعدّت الدفعات بمقدار ' + fmtMoney(Math.abs(t.balance)) +
          '. لو هتقفل الحساب بالرقم ده، سجّل الدفعة الناقصة الأول أو اكتب سبب العجز في ملاحظة التصفية.'
        : 'لسه فيه ' + fmtMoney(t.balance) + ' متبقّية من الدفعات. لو المبلغ ده هيترد للعميل أو هيتنقل لمشروع تاني، اكتبه في ملاحظة التصفية.';
    }

    $('#closeNote').value = p.closingNote || '';
    openModal('modalClose');
  }

  $('#closeForm').addEventListener('submit', e => {
    e.preventDefault();
    const id = closingTargetId;
    const p = projectById(id);
    if (!p) { requestClose(); return; }
    const t = totalsOf(p);
    const note = $('#closeNote').value.trim().slice(0, 300);

    const ok = commit(d => {
      const x = d.projects.find(k => k.id === id);
      if (!x) return;
      x.status = 'archived';
      x.closedAt = Date.now();
      x.closingNote = note;
      // لقطة الأرقام وقت التصفية: مرجع ثابت للتقرير المطبوع
      x.closing = { inflows: t.inflows, expenses: t.expenses, balance: t.balance };
      x.updatedAt = Date.now();
    });

    if (ok) {
      requestClose();
      buzz([18, 40, 18]);
      toast('تم تصفية «' + p.name + '» وأرشفته. البيانات للقراءة فقط.', 'success', 6000);
      renderAll();
      goto('projects');
    }
  });

  async function reopenProject(id) {
    const p = projectById(id);
    if (!p) return;
    const yes = await confirmDialog({
      title: 'إعادة فتح المشروع',
      message: 'هيرجع «' + p.name + '» مشروعاً شغّالاً وتقدر تسجّل فيه من جديد. ' +
        'أرقام التصفية المحفوظة هتتلغى، وأي تقرير طبعته قبل كده مش هيطابق الأرقام الجديدة.',
      actions: [
        { label: 'افتح المشروع', value: true, variant: 'btn-primary' },
        { label: 'إلغاء', value: null }
      ]
    });
    if (!yes) return;
    commit(d => {
      const x = d.projects.find(k => k.id === id);
      if (!x) return;
      x.status = 'active';
      x.closedAt = null;
      x.closing = null;
      x.updatedAt = Date.now();
    });
    toast('تم إعادة فتح المشروع', 'success');
  }

  async function deleteProject(id) {
    const p = projectById(id);
    if (!p) return;
    const t = totalsOf(p);

    /* حذف مشروع = حذف عشرات العمليات دفعة واحدة، وهو أخطر زر في
       التطبيق بعد المسح الشامل. فبنعرض حجم الخسارة بالأرقام،
       وبنعرض التصدير كخيار أول، وبنسيب باب تراجع لسبع ثوانٍ. */
    const choice = await confirmDialog({
      title: 'حذف مشروع «' + p.name + '»',
      message: 'هيتم حذف ' + intFmt.format(p.expenses.length) + ' عملية صرف و' +
        intFmt.format(p.inflows.length) + ' دفعة بإجمالي مصروف ' + fmtMoney(t.expenses) + '. ' +
        'البنود المشتركة مش هتتأثر.',
      actions: [
        { label: 'صدّر نسخة احتياطية أولاً', value: 'export', variant: 'btn-primary' },
        { label: 'احذف المشروع', value: 'delete', variant: 'btn-danger' },
        { label: 'إلغاء', value: null }
      ]
    });

    if (choice === 'export') { exportJson(); return; }
    if (choice !== 'delete') return;

    takeSnapshot();
    const idx = db.projects.findIndex(x => x.id === id);
    const wasActive = db.activeProjectId === id;
    const removed = JSON.parse(JSON.stringify(p));

    commit(d => {
      d.projects = d.projects.filter(x => x.id !== id);
      if (d.activeProjectId === id) {
        const next = d.projects.find(x => x.status === 'active') || d.projects[0];
        d.activeProjectId = next ? next.id : null;
      }
    });
    renderAll();
    goto('projects');

    deleteWithUndo('مشروع «' + removed.name + '»', d => {
      d.projects.splice(Math.min(idx, d.projects.length), 0, removed);
      if (wasActive) d.activeProjectId = removed.id;
    });
  }

  /* ---------------------- أحداث شاشة المشاريع ---------------------- */
  function projectListHandler(e) {
    const open = e.target.closest('[data-open-project]');
    if (open) { switchProject(open.dataset.openProject); return; }

    const edit = e.target.closest('[data-edit-project]');
    if (edit) { openProjectModal(edit.dataset.editProject); return; }

    const close = e.target.closest('[data-close-project]');
    if (close) { openCloseModal(close.dataset.closeProject); return; }

    const reopen = e.target.closest('[data-reopen-project]');
    if (reopen) { reopenProject(reopen.dataset.reopenProject); return; }

    const del = e.target.closest('[data-del-project]');
    if (del) deleteProject(del.dataset.delProject);
  }

  $('#projectList').addEventListener('click', projectListHandler);
  $('#archiveList').addEventListener('click', projectListHandler);
  $('#btnAddProject').addEventListener('click', () => openProjectModal());
  $('#btnAddProjectEmpty').addEventListener('click', () => openProjectModal());
  $('#projectChip').addEventListener('click', () => goto('projects'));

  /* لو مجلد icons مش مرفوع أو مساره غلط، شعار الترويسة بيبقى مربع
     مكسور. بنستبدله برمز مرسوم من مكتبة الأيقونات نفسها، فالتطبيق
     يفضل شكله سليم بدل ما يبان معطوباً. CSP بيمنع onerror داخل HTML
     فبنربط الحدث من هنا. */
  (function brandMarkFallback() {
    const img = $('#brandMark');
    if (!img) return;
    const swap = () => {
      if (img.dataset.swapped === '1') return;
      img.dataset.swapped = '1';
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('class', 'ic brand-fallback');
      svg.setAttribute('aria-hidden', 'true');
      const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
      use.setAttribute('href', '#i-logo');
      use.setAttributeNS('http://www.w3.org/1999/xlink', 'xlink:href', '#i-logo');
      svg.appendChild(use);
      if (img.parentNode) img.parentNode.replaceChild(svg, img);
    };
    img.addEventListener('error', swap);
    // الصورة ممكن تكون فشلت قبل ما نربط الحدث
    if (img.complete && img.naturalWidth === 0) swap();
  })();

  function renderDashboard() {
    const t = totals();

    $('#statInflows').textContent = fmtMoney(t.inflows);
    $('#statExpenses').textContent = fmtMoney(t.expenses);
    $('#statInflowsMeta').textContent = pj().inflows.length
      ? intFmt.format(pj().inflows.length) + ' دفعة مسجّلة'
      : 'لا توجد دفعات بعد';
    $('#statExpensesMeta').textContent = pj().expenses.length
      ? intFmt.format(pj().expenses.length) + ' عملية صرف'
      : 'لا توجد مصروفات بعد';

    const card = $('#balanceCard');
    const deficit = t.balance < 0;
    card.classList.toggle('is-deficit', deficit);
    $('#balanceLabel').textContent = deficit ? 'العجز في الميزانية' : 'المتبقي من الميزانية';
    $('#statBalance').textContent = fmtMoney(Math.abs(t.balance));
    $('#statBalanceMeta').textContent = !pj().inflows.length && !pj().expenses.length
      ? 'سجّل أول دفعة عشان تبدأ'
      : deficit ? 'المصروفات تجاوزت الدفعات المتاحة' : 'متاح للصرف حالياً';

    const pctShown = Math.min(t.pct, 100);
    const bar = $('#progressBar');
    bar.style.width = pctShown.toFixed(1) + '%';
    bar.classList.toggle('is-warn', t.pct >= 80 && t.pct <= 100);
    bar.classList.toggle('is-over', t.pct > 100);

    const pill = $('#progressPct');
    pill.textContent = intFmt.format(Math.round(t.pct)) + '٪';
    pill.classList.toggle('is-warn', t.pct >= 80 && t.pct <= 100);
    pill.classList.toggle('is-over', t.pct > 100);

    $('#progressAria').textContent = t.inflows === 0 && t.expenses === 0
      ? 'لم يتم صرف أي مبلغ من الميزانية حتى الآن.'
      : t.pct > 100
        ? 'المصروفات تعدّت الميزانية بمقدار ' + fmtMoney(Math.abs(t.balance)) + '.'
        : 'تم صرف ' + intFmt.format(Math.round(t.pct)) + '٪ من إجمالي الدفعات.';

    // بيانات المشروع أعلى لوحة التحكم (وتظهر أيضاً في المطبوع)
    const p = pj();
    const idn = [p.client, p.location].filter(Boolean).join(' • ');
    $('#dashProjectName').textContent = p.name || '—';
    $('#dashProjectMeta').textContent = idn || (p.startDate ? 'بدأ في ' + fmtDate(p.startDate) : '');

    renderPeriodOptions();
    renderReports();
  }

  function renderPeriodOptions() {
    const months = activeMonths();
    const sel = $('#periodSelect');
    if (ui.period !== 'all' && months.indexOf(ui.period) === -1) ui.period = 'all';
    sel.innerHTML = '<option value="all">كل الفترات</option>' +
      months.map(m => '<option value="' + m + '">' + escapeHtml(monthLabel(m)) + '</option>').join('');
    sel.value = ui.period;
    sel.disabled = months.length === 0;
  }

  /* ==========================================================
     التقارير
     ========================================================== */
  function renderReports() {
    const list = periodExpenses();
    const total = sumMinor(list);

    $('#reportScope').textContent = ui.period === 'all'
      ? 'التحليل شامل كل الفترات — ' + intFmt.format(list.length) + ' عملية بإجمالي ' + fmtMoney(total)
      : 'تحليل شهر ' + monthLabel(ui.period) + ' — ' + intFmt.format(list.length) + ' عملية بإجمالي ' + fmtMoney(total);

    renderCategoryReport(list, total);
    renderTypeSplit(list, total);
    renderTrend();
    renderPayees(list);
  }

  function renderCategoryReport(list, total) {
    const map = new Map();
    list.forEach(e => {
      const row = map.get(e.categoryId) || { cat: catById(e.categoryId), total: 0, count: 0 };
      row.total += e.amountMinor;
      row.count += 1;
      map.set(e.categoryId, row);
    });
    const rows = Array.from(map.values()).filter(r => r.cat).sort((a, b) => b.total - a.total);

    $('#stackBar').innerHTML = rows.map(r =>
      '<span class="stack-seg" style="width:' + ((r.total / total) * 100).toFixed(2) + '%;background:' +
      escapeHtml(r.cat.color) + '" title="' + escapeHtml(r.cat.name) + '"></span>'
    ).join('');
    $('#stackBar').hidden = rows.length === 0;

    $('#categoryLegend').innerHTML = rows.map(r => {
      const pct = (r.total / total) * 100;
      return '<li><button type="button" class="legend-row" data-cat-filter="' + escapeHtml(r.cat.id) + '">' +
        catBadge(r.cat) +
        '<span class="legend-main">' +
          '<span class="legend-name">' + escapeHtml(r.cat.name) + '</span>' +
          '<span class="legend-meta">' + intFmt.format(r.count) + ' عملية' + (r.cat.archived ? ' • مؤرشف' : '') + '</span>' +
        '</span>' +
        '<span class="legend-end">' +
          '<span class="legend-amount">' + fmtMoney(r.total) + '</span>' +
          '<span class="legend-pct">' + pct.toFixed(1) + '٪</span>' +
        '</span>' +
      '</button></li>';
    }).join('');

    $('#emptyCategories').hidden = rows.length > 0;
  }

  function renderTypeSplit(list, total) {
    const materials = sumMinor(list.filter(e => e.type === 'materials'));
    const labor = total - materials;
    $('#statMaterials').textContent = fmtMoney(materials);
    $('#statLabor').textContent = fmtMoney(labor);

    const host = $('#duoBar');
    if (!total) { host.innerHTML = ''; host.hidden = true; return; }
    host.hidden = false;
    const mp = (materials / total) * 100;
    // النسبة تُكتب داخل الشريط فقط لو فيه مساحة كافية لقراءتها
    host.innerHTML =
      '<span class="duo-seg duo-materials" style="width:' + mp.toFixed(2) + '%">' +
        (mp >= 16 ? intFmt.format(Math.round(mp)) + '٪ خامات' : '') + '</span>' +
      '<span class="duo-seg duo-labor" style="width:' + (100 - mp).toFixed(2) + '%">' +
        (100 - mp >= 16 ? intFmt.format(Math.round(100 - mp)) + '٪ مصنعية' : '') + '</span>';
  }

  function renderTrend() {
    const months = activeMonths().slice(0, 6).reverse(); // آخر ٦ شهور، الأقدم أولاً
    const host = $('#trendChart');
    const enough = months.length >= 2;
    host.hidden = !enough;
    $('#emptyTrend').hidden = enough;
    $('#trendAvg').textContent = '—';
    if (!enough) { host.innerHTML = ''; return; }

    const data = months.map(m => ({
      m: m,
      total: sumMinor(pj().expenses.filter(e => monthOf(e.date) === m))
    }));
    const max = data.reduce((a, d) => Math.max(a, d.total), 0) || 1;
    const avg = data.reduce((a, d) => a + d.total, 0) / data.length;
    $('#trendAvg').textContent = 'المتوسط ' + fmtMoney(Math.round(avg));

    host.innerHTML = data.map(d =>
      '<div class="trend-col' + (d.m === ui.period ? ' is-current' : '') + '">' +
        '<span class="trend-val">' + intFmt.format(Math.round(d.total / 100)) + '</span>' +
        '<span class="trend-bar-wrap"><span class="trend-bar" style="height:' +
          Math.max(4, (d.total / max) * 100).toFixed(1) + '%"></span></span>' +
        '<span class="trend-label">' + escapeHtml(monthLabel(d.m, true)) + '</span>' +
      '</div>'
    ).join('');
  }

  function renderPayees(list) {
    const map = new Map();
    list.forEach(e => {
      const key = (e.payee || '').trim();
      if (!key) return;
      map.set(key, (map.get(key) || 0) + e.amountMinor);
    });
    const rows = Array.from(map.entries()).sort((a, b) => b[1] - a[1]).slice(0, 5);
    const max = rows.length ? rows[0][1] : 1;

    $('#payeeList').innerHTML = rows.map((r, i) =>
      '<li class="rank-row">' +
        '<span class="rank-no">' + intFmt.format(i + 1) + '</span>' +
        '<span class="rank-main">' +
          '<span class="rank-name">' + escapeHtml(r[0]) + '</span>' +
          '<span class="rank-track"><span class="rank-fill" style="width:' + ((r[1] / max) * 100).toFixed(1) + '%"></span></span>' +
        '</span>' +
        '<span class="rank-amount">' + fmtMoney(r[1]) + '</span>' +
      '</li>'
    ).join('');
    $('#emptyPayees').hidden = rows.length > 0;
  }

  function filteredExpenses() {
    const q = ui.search.trim().toLowerCase();
    const qDigits = normalizeDigits(ui.search).replace(/[^0-9.]/g, '');
    return pj().expenses
      .filter(e => ui.filterCategory === 'all' || e.categoryId === ui.filterCategory)
      .filter(e => ui.filterType === 'all' || e.type === ui.filterType)
      .filter(e => (!ui.filterFrom || e.date >= ui.filterFrom) && (!ui.filterTo || e.date <= ui.filterTo))
      .filter(e => {
        if (!q) return true;
        const cat = catById(e.categoryId);
        const hay = [e.payee, e.notes, cat ? cat.name : '', TYPE_LABELS[e.type]].join(' ').toLowerCase();
        if (hay.indexOf(q) !== -1) return true;
        // البحث بالمبلغ أيضاً (يقبل الأرقام العربية)
        return qDigits.length > 0 && String(e.amountMinor / 100).indexOf(qDigits) !== -1;
      })
      .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.createdAt - a.createdAt));
  }

  function renderLog() {
    const list = filteredExpenses();
    const host = $('#expenseList');

    host.innerHTML = list.map(e => {
      const cat = catById(e.categoryId);
      const title = e.payee ? escapeHtml(e.payee) : (cat ? escapeHtml(cat.name) : 'مصروف');
      return '<li class="row" data-expense-id="' + escapeHtml(e.id) + '">' +
        catBadge(cat) +
        '<div class="row-body">' +
          '<div class="row-title"><span class="truncate">' + title + '</span>' +
            '<span class="chip chip-' + e.type + '">' + (e.type === 'materials' ? 'خامات' : 'مصنعية') + '</span>' +
          '</div>' +
          '<div class="row-sub"><span>' + escapeHtml(cat ? cat.name : 'بند محذوف') + '</span>' +
            '<span class="row-date" data-abs="' + escapeHtml(fmtDateAbs(e.date)) + '">' + fmtDate(e.date) + '</span></div>' +
          (e.notes ? '<p class="row-note">' + escapeHtml(e.notes) + '</p>' : '') +
        '</div>' +
        '<div class="row-end"><span class="amount">' + fmtMoney(e.amountMinor) + '</span>' +
          '<div class="row-actions">' +
            '<button type="button" class="act" data-edit-expense="' + escapeHtml(e.id) + '" aria-label="تعديل المصروف"><svg class="ic ic-sm" aria-hidden="true"><use href="#i-edit" xlink:href="#i-edit"></use></svg></button>' +
            '<button type="button" class="act act-danger" data-del-expense="' + escapeHtml(e.id) + '" aria-label="حذف المصروف"><svg class="ic ic-sm" aria-hidden="true"><use href="#i-trash" xlink:href="#i-trash"></use></svg></button>' +
          '</div>' +
        '</div>' +
      '</li>';
    }).join('');

    $('#emptyLog').hidden = list.length > 0;
    if (!pj().expenses.length) {
      $('#emptyLog').textContent = 'السجل فاضي. اضغط زر «＋» عشان تسجّل أول مصروف.';
    } else {
      $('#emptyLog').textContent = 'مفيش مصروفات مطابقة. جرّب تغيّر البحث أو التصفية.';
    }

    const sum = sumMinor(list);
    $('#logSummary').textContent = list.length
      ? intFmt.format(list.length) + ' عملية بإجمالي ' + fmtMoney(sum)
      : 'لا توجد نتائج';

    const dirty = ui.search || ui.filterCategory !== 'all' || ui.filterType !== 'all' ||
      ui.filterFrom || ui.filterTo;
    $('#filterClear').hidden = !dirty;

    // نطاق التاريخ يظهر كسطر صريح: المستخدم لازم يعرف إن فيه فترة مفعّلة
    const range = dateRangeText();
    $('#rangeLabel').textContent = range ? 'الفترة المعروضة: ' + range : '';
    $('#rangeLabel').hidden = !range;

    /* حالة مستحيلة يقع فيها المستخدم بسهولة: «من» بعد «إلى» بترجّع صفر
       نتائج بدون سبب واضح، فبنقولها صراحةً بدل قائمة فاضية غامضة */
    const bad = ui.filterFrom && ui.filterTo && ui.filterFrom > ui.filterTo;
    $('#rangeError').hidden = !bad;
    if (bad) $('#rangeError').textContent = 'تاريخ البداية بعد تاريخ النهاية — غيّر أحدهما.';
  }

  function renderInflows() {
    const list = pj().inflows.slice().sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.createdAt - a.createdAt));
    $('#inflowTotal').textContent = fmtMoney(sumMinor(pj().inflows));

    $('#inflowList').innerHTML = list.map(i =>
      '<li class="row" data-inflow-id="' + escapeHtml(i.id) + '">' +
        '<i class="row-mark" style="background:#E9B949"></i>' +
        '<div class="row-body">' +
          '<div class="row-title"><span class="truncate">' + escapeHtml(i.source || 'دفعة ميزانية') + '</span></div>' +
          '<div class="row-sub"><span class="row-date" data-abs="' + escapeHtml(fmtDateAbs(i.date)) + '">' + fmtDate(i.date) + '</span></div>' +
          (i.notes ? '<p class="row-note">' + escapeHtml(i.notes) + '</p>' : '') +
        '</div>' +
        '<div class="row-end"><span class="amount amount-in">+ ' + fmtMoney(i.amountMinor) + '</span>' +
          '<div class="row-actions">' +
            '<button type="button" class="act" data-edit-inflow="' + escapeHtml(i.id) + '" aria-label="تعديل الدفعة"><svg class="ic ic-sm" aria-hidden="true"><use href="#i-edit" xlink:href="#i-edit"></use></svg></button>' +
            '<button type="button" class="act act-danger" data-del-inflow="' + escapeHtml(i.id) + '" aria-label="حذف الدفعة"><svg class="ic ic-sm" aria-hidden="true"><use href="#i-trash" xlink:href="#i-trash"></use></svg></button>' +
          '</div>' +
        '</div>' +
      '</li>').join('');

    $('#emptyInflows').hidden = list.length > 0;
  }

  function renderCategoryOptions() {
    /* نطاق المشروع مقصود هنا: لو عرضنا بنود مستخدمة في مشاريع تانية
       هيبقى في التصفية خيارات نتيجتها صفر دايماً — وده إرباك بلا فايدة */
    const stats = categoryStats();

    // قائمة تصفية السجل: البنود النشطة + أي بند عليه حركة في هذا المشروع
    const forFilter = db.categories
      .filter(c => !c.archived || ((stats.find(s => s.cat.id === c.id) || {}).count > 0))
      .sort((a, b) => a.name.localeCompare(b.name, 'ar'));

    const filterSel = $('#filterCategory');
    filterSel.innerHTML = '<option value="all">كل البنود</option>' +
      forFilter.map(c => '<option value="' + escapeHtml(c.id) + '">' + escapeHtml(c.name) + '</option>').join('');
    filterSel.value = db.categories.some(c => c.id === ui.filterCategory) ? ui.filterCategory : 'all';
    if (filterSel.value === 'all') ui.filterCategory = 'all';
  }

  /**
   * شبكة البنود داخل نموذج المصروف.
   * القائمة المنسدلة كانت تتطلب فتح قائمة النظام ثم التمرير ثم الاختيار؛
   * الشبكة تختصرها لضغطة واحدة، والأيقونة تُميّز البند قبل قراءة الاسم.
   */
  function renderExpensePicker(selectedId) {
    const list = db.categories.filter(c => !c.archived);
    const chosen = catById(selectedId);
    // البند المؤرشف يظهر فقط أثناء تعديل مصروف قديم مرتبط به
    if (chosen && chosen.archived) list.push(chosen);
    list.sort((a, b) => a.name.localeCompare(b.name, 'ar'));

    $('#expenseCategoryPicker').innerHTML = list.map(c =>
      '<button type="button" class="pick' + (c.id === selectedId ? ' is-active' : '') +
      '" data-pick-cat="' + escapeHtml(c.id) + '" role="radio" aria-checked="' + (c.id === selectedId) +
      '" style="border-color:' + (c.id === selectedId ? escapeHtml(c.color) : 'transparent') + '">' +
        catBadge(c) +
        '<span class="pick-name">' + escapeHtml(c.name) + (c.archived ? ' (مؤرشف)' : '') + '</span>' +
      '</button>'
    ).join('');
    $('#expenseCategory').value = selectedId || '';
  }

  $('#expenseCategoryPicker').addEventListener('click', e => {
    const btn = e.target.closest('[data-pick-cat]');
    if (!btn) return;
    renderExpensePicker(btn.dataset.pickCat);
    showError('expenseCategory', 'errCategory', '');
    buzz(10);
  });

  function renderCategoryManager() {
    // 'all' لأن قرار الأرشفة أو الحذف بيخص كل المشاريع مش المشروع المفتوح
    const stats = categoryStats('all').sort((a, b) => a.cat.name.localeCompare(b.cat.name, 'ar'));
    $('#categoryList').innerHTML = stats.map(r =>
      '<li class="row" data-category-id="' + escapeHtml(r.cat.id) + '">' +
        catBadge(r.cat) +
        '<div class="row-body">' +
          '<div class="row-title"><span class="truncate">' + escapeHtml(r.cat.name) + '</span>' +
            (r.cat.archived ? '<span class="chip chip-archived">مؤرشف</span>' : '') +
          '</div>' +
          '<div class="row-sub"><span>' + intFmt.format(r.count) + ' عملية</span><span>' + fmtMoney(r.total) + '</span></div>' +
        '</div>' +
        '<div class="row-actions">' +
          '<button type="button" class="act" data-edit-category="' + escapeHtml(r.cat.id) + '" aria-label="تعديل البند"><svg class="ic ic-sm" aria-hidden="true"><use href="#i-edit" xlink:href="#i-edit"></use></svg></button>' +
          '<button type="button" class="act" data-archive-category="' + escapeHtml(r.cat.id) + '" aria-label="' + (r.cat.archived ? 'إعادة تفعيل البند' : 'أرشفة البند') + '"><svg class="ic ic-sm" aria-hidden="true"><use href="' + (r.cat.archived ? '#i-refresh' : '#i-box') +
            '" xlink:href="' + (r.cat.archived ? '#i-refresh' : '#i-box') + '"></use></svg></button>' +
          '<button type="button" class="act act-danger" data-del-category="' + escapeHtml(r.cat.id) + '" aria-label="حذف البند"><svg class="ic ic-sm" aria-hidden="true"><use href="#i-trash" xlink:href="#i-trash"></use></svg></button>' +
        '</div>' +
      '</li>').join('');
  }

  function renderSettings() {
    $('#currencyInput').value = db.settings.currency;
    $('#companyName').value = db.company.name || '';
    $('#companyPhone').value = db.company.phone || '';
    $('#startOnProjects').checked = !!db.settings.alwaysStartOnProjects;
    renderLogoPreview();
    $('#themeSelect').value = db.settings.theme;
    $('#encryptBackup').checked = !!db.settings.encryptBackups;
    $('#curHintExpense').textContent = db.settings.currency;
    $('#curHintInflow').textContent = db.settings.currency;

    const last = db.meta.lastBackupAt;
    const stateEl = $('#backupState');
    if (!last) {
      $('#lastBackup').textContent = 'لم يتم أخذ نسخة احتياطية بعد. البيانات على هذا الجهاز فقط.';
      stateEl.classList.add('is-stale');
    } else {
      const days = Math.floor((Date.now() - last) / 86400000);
      $('#lastBackup').textContent = 'آخر نسخة احتياطية: ' + fmtDate(todayISO(new Date(last))) +
        (days >= BACKUP_STALE_DAYS ? ' — مضى عليها ' + intFmt.format(days) + ' يوم' : '');
      stateEl.classList.toggle('is-stale', days >= BACKUP_STALE_DAYS);
    }

    let bytes = 0;
    try { bytes = new Blob([localStorage.getItem(DB_KEY) || '']).size; } catch (e) { bytes = 0; }
    const exp = db.projects.reduce((a, p) => a + p.expenses.length, 0);
    const inf = db.projects.reduce((a, p) => a + p.inflows.length, 0);
    const kb = Math.max(1, Math.round(bytes / 1024));
    $('#storageInfo').textContent = 'حجم البيانات المحفوظة: ' + intFmt.format(kb) + ' كيلوبايت • ' +
      intFmt.format(db.projects.length) + ' مشروع • ' + intFmt.format(exp) + ' مصروف • ' + intFmt.format(inf) + ' دفعة';

    /* تحذير مبكر: المتصفح بيدي التطبيق حوالي ٥ ميجابايت. مع تراكم
       المشاريع والشعار، لازم المستخدم يعرف قبل ما يوصل للحائط. */
    const warn = $('#storageWarn');
    if (kb > 3200) {
      warn.hidden = false;
      warn.textContent = 'اقتربت من حد التخزين المسموح للمتصفح. صدّر نسخة احتياطية واحذف المشاريع القديمة المؤرشفة.';
    } else { warn.hidden = true; }
  }

  /* ==========================================================
     هوية الشركة (تظهر في رأس التقارير المطبوعة)
     ==========================================================
     الشعار بيتخزّن كـ data URL جوّه نفس مفتاح localStorage، ومع كل
     تعديل بيتكتب كامل. فبنصغّر الصورة إجبارياً قبل التخزين بدل ما
     نستنى مستخدماً يرفع صورة ٤ ميجابايت فيقفل التطبيق بالكامل.
  */
  function renderLogoPreview() {
    const box = $('#logoPreview');
    const has = !!db.company.logo;
    box.innerHTML = has
      ? '<img src="' + db.company.logo + '" alt="شعار الشركة">'
      : '<span class="logo-empty">لا يوجد شعار</span>';
    $('#btnRemoveLogo').hidden = !has;
    // نفس الشعار في رأس المطبوع
    const ph = $('#printLogo');
    if (has) { ph.src = db.company.logo; ph.hidden = false; } else { ph.removeAttribute('src'); ph.hidden = true; }
  }

  /** يصغّر الصورة داخل canvas ويرجع data URL بصيغة PNG */
  function shrinkImage(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        const scale = Math.min(1, LOGO_MAX_PX / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w; canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        let out = canvas.toDataURL('image/png');
        // الشعارات الملوّنة الكبيرة ممكن تفضل تقيلة كـ PNG، فننزل لـ JPEG
        if (out.length > LOGO_MAX_BYTES) out = canvas.toDataURL('image/jpeg', 0.82);
        resolve(out);
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('bad image')); };
      img.src = url;
    });
  }

  async function handleLogoFile(file) {
    if (!/^image\//.test(file.type)) {
      toast('اختر ملف صورة (PNG أو JPG).', 'error');
      return;
    }
    let dataUrl;
    try {
      dataUrl = await shrinkImage(file);
    } catch (err) {
      toast('تعذّرت قراءة الصورة. جرّب صورة تانية.', 'error', 5000);
      return;
    }
    if (dataUrl.length > LOGO_MAX_BYTES) {
      toast('الشعار كبير جداً حتى بعد التصغير. استخدم صورة أبسط أو بخلفية شفافة.', 'error', 6000);
      return;
    }
    const ok = commit(d => { d.company.logo = dataUrl; });
    if (ok) { renderLogoPreview(); toast('تم حفظ الشعار', 'success'); }
  }

  /* ==========================================================
     المظهر (فاتح / داكن)
     ========================================================== */
  const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');

  function applyTheme() {
    const pref = db.settings.theme;
    const dark = pref === 'dark' || (pref === 'auto' && darkQuery.matches);
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
    /* iOS بيلوّن شريط الحالة في التطبيق المثبّت من theme-color، لكنه
       بيقرأه مرة واحدة عند الإقلاع ولا بيتابع استعلامات prefers-color-scheme.
       فبنحقن وسماً واحداً بدون media ونحدّثه يدوياً مع كل تبديل مظهر. */
    let m = document.querySelector('meta[name="theme-color"]:not([media])');
    if (!m) {
      m = document.createElement('meta');
      m.setAttribute('name', 'theme-color');
      document.head.appendChild(m);
    }
    m.setAttribute('content', dark ? '#141F3A' : '#F3F5FA');

    const use = $('#themeToggle use');
    if (use) use.setAttribute('href', dark ? '#i-sun' : '#i-moon');
    $('#themeToggle').setAttribute('aria-label', dark ? 'التبديل إلى المظهر الفاتح' : 'التبديل إلى المظهر الداكن');
  }
  darkQuery.addEventListener('change', () => { if (db.settings.theme === 'auto') applyTheme(); });

  $('#themeToggle').addEventListener('click', () => {
    const dark = document.documentElement.getAttribute('data-theme') === 'dark';
    commit(d => { d.settings.theme = dark ? 'light' : 'dark'; });
    applyTheme();
  });

  $('#themeSelect').addEventListener('change', e => {
    commit(d => { d.settings.theme = e.target.value; });
    applyTheme();
  });

  /* ==========================================================
     نموذج المصروف
     ========================================================== */
  function setExpenseType(type) {
    $('#expenseType').value = type;
    $$('[data-type-pick]').forEach(b => {
      const on = b.dataset.typePick === type;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-checked', on ? 'true' : 'false');
    });
  }

  function showError(inputId, errorId, message) {
    // لو الحقل مخفي (مثل اختيار البند) نضع علامة الخطأ على الشبكة المرئية
    const input = inputId === 'expenseCategory'
      ? document.getElementById('expenseCategoryPicker')
      : document.getElementById(inputId);
    const err = document.getElementById(errorId);
    if (message) {
      input.classList.add('is-invalid');
      input.setAttribute('aria-invalid', 'true');
      err.textContent = message;
      err.hidden = false;
    } else {
      input.classList.remove('is-invalid');
      input.removeAttribute('aria-invalid');
      err.hidden = true;
    }
  }

  function openExpenseModal(id) {
    if (!ensureEditable()) return;
    const form = $('#expenseForm');
    form.reset();
    ['errAmount', 'errCategory', 'errDate'].forEach(x => { document.getElementById(x).hidden = true; });
    $$('#expenseForm .input').forEach(i => i.classList.remove('is-invalid'));

    const active = db.categories.filter(c => !c.archived);
    if (!active.length) {
      toast('مفيش بنود نشطة. أضف بند من الإعدادات الأول.', 'error', 5000);
      goto('settings');
      return;
    }

    if (id) {
      const e = pj().expenses.find(x => x.id === id);
      if (!e) return;
      $('#expenseModalTitle').textContent = 'تعديل مصروف';
      $('#expenseSubmitLabel').textContent = 'حفظ التعديل';
      $('#expenseId').value = e.id;
      $('#expenseAmount').value = (e.amountMinor / 100).toFixed(2);
      renderExpensePicker(e.categoryId);
      setExpenseType(e.type);
      $('#expensePayee').value = e.payee;
      $('#expenseDate').value = e.date;
      $('#expenseNotes').value = e.notes;
    } else {
      $('#expenseModalTitle').textContent = 'تسجيل مصروف';
      $('#expenseSubmitLabel').textContent = 'حفظ المصروف';
      $('#expenseId').value = '';
      $('#expenseDate').value = todayISO();
      setExpenseType('materials');
      // لو المستخدم مصفّي على بند معيّن، نختاره تلقائياً لتسريع الإدخال
      const preset = (ui.filterCategory !== 'all' && active.some(c => c.id === ui.filterCategory))
        ? ui.filterCategory : '';
      renderExpensePicker(preset);
    }
    openModal('modalExpense');
  }

  $$('[data-type-pick]').forEach(b => b.addEventListener('click', () => setExpenseType(b.dataset.typePick)));

  $('#expenseForm').addEventListener('submit', e => {
    e.preventDefault();
    if (!ensureEditable()) { requestClose(); return; }
    const amountMinor = parseAmountToMinor($('#expenseAmount').value);
    const categoryId = $('#expenseCategory').value;
    const date = $('#expenseDate').value;
    let ok = true;

    if (amountMinor === null) { showError('expenseAmount', 'errAmount', 'اكتب مبلغاً صحيحاً أكبر من صفر.'); ok = false; }
    else showError('expenseAmount', 'errAmount', '');

    if (!categoryId) { showError('expenseCategory', 'errCategory', 'اضغط على البند المناسب من الشبكة فوق.'); ok = false; }
    else showError('expenseCategory', 'errCategory', '');

    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) { showError('expenseDate', 'errDate', 'اختر تاريخاً صحيحاً.'); ok = false; }
    else showError('expenseDate', 'errDate', '');

    if (!ok) return;

    const id = $('#expenseId').value;
    const payload = {
      amountMinor: amountMinor,
      categoryId: categoryId,
      type: $('#expenseType').value === 'labor' ? 'labor' : 'materials',
      payee: $('#expensePayee').value.trim(),
      date: date,
      notes: $('#expenseNotes').value.trim(),
      updatedAt: Date.now()
    };

    const saved = commit(d => {
      const p = pjIn(d);
      if (!p) throw new Error('no active project');
      if (id) {
        const idx = p.expenses.findIndex(x => x.id === id);
        if (idx !== -1) p.expenses[idx] = Object.assign({}, p.expenses[idx], payload);
      } else {
        p.expenses.push(Object.assign({ id: uid('exp'), createdAt: Date.now() }, payload));
      }
      p.updatedAt = Date.now();
    });

    if (saved) {
      requestClose();
      const t = totals();
      if (t.balance < 0) {
        buzz([30, 60, 30]);
        toast('تم الحفظ — انتبه: المصروفات تعدّت الميزانية بـ ' + fmtMoney(Math.abs(t.balance)), 'error', 6000);
      } else {
        buzz(22);
        toast(id ? 'تم حفظ التعديل' : 'تم تسجيل المصروف', 'success');
      }
    }
  });

  /* ==========================================================
     نموذج الدفعة
     ========================================================== */
  function openInflowModal(id) {
    if (!ensureEditable()) return;
    const form = $('#inflowForm');
    form.reset();
    ['errInflowAmount', 'errInflowDate'].forEach(x => { document.getElementById(x).hidden = true; });
    $$('#inflowForm .input').forEach(i => i.classList.remove('is-invalid'));

    if (id) {
      const i = pj().inflows.find(x => x.id === id);
      if (!i) return;
      $('#inflowModalTitle').textContent = 'تعديل دفعة';
      $('#inflowSubmitLabel').textContent = 'حفظ التعديل';
      $('#inflowId').value = i.id;
      $('#inflowAmount').value = (i.amountMinor / 100).toFixed(2);
      $('#inflowDate').value = i.date;
      $('#inflowSource').value = i.source;
      $('#inflowNotes').value = i.notes;
    } else {
      $('#inflowModalTitle').textContent = 'تسجيل دفعة';
      $('#inflowSubmitLabel').textContent = 'حفظ الدفعة';
      $('#inflowId').value = '';
      $('#inflowDate').value = todayISO();
    }
    openModal('modalInflow');
  }

  $('#inflowForm').addEventListener('submit', e => {
    e.preventDefault();
    if (!ensureEditable()) { requestClose(); return; }
    const amountMinor = parseAmountToMinor($('#inflowAmount').value);
    const date = $('#inflowDate').value;
    let ok = true;

    if (amountMinor === null) { showError('inflowAmount', 'errInflowAmount', 'اكتب مبلغاً صحيحاً أكبر من صفر.'); ok = false; }
    else showError('inflowAmount', 'errInflowAmount', '');

    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) { showError('inflowDate', 'errInflowDate', 'اختر تاريخاً صحيحاً.'); ok = false; }
    else showError('inflowDate', 'errInflowDate', '');

    if (!ok) return;

    const id = $('#inflowId').value;
    const payload = {
      amountMinor: amountMinor,
      date: date,
      source: $('#inflowSource').value.trim(),
      notes: $('#inflowNotes').value.trim(),
      updatedAt: Date.now()
    };

    const saved = commit(d => {
      const p = pjIn(d);
      if (!p) throw new Error('no active project');
      if (id) {
        const idx = p.inflows.findIndex(x => x.id === id);
        if (idx !== -1) p.inflows[idx] = Object.assign({}, p.inflows[idx], payload);
      } else {
        p.inflows.push(Object.assign({ id: uid('inf'), createdAt: Date.now() }, payload));
      }
      p.updatedAt = Date.now();
    });

    if (saved) {
      requestClose();
      // تحذير مهم: تقليل دفعة قديمة ممكن يقلب الرصيد إلى عجز
      const t = totals();
      buzz(22);
      if (t.balance < 0) toast('تم الحفظ — الرصيد أصبح عجزاً بمقدار ' + fmtMoney(Math.abs(t.balance)), 'error', 6000);
      else toast(id ? 'تم حفظ التعديل' : 'تم تسجيل الدفعة', 'success');
    }
  });

  /* ==========================================================
     إدارة البنود
     ========================================================== */
  function renderCategoryEditor(color, icon) {
    $('#categoryColor').value = color;
    $('#categoryIcon').value = icon;

    $('#colorSwatches').innerHTML = PALETTE.map(c =>
      '<button type="button" class="swatch' + (c === color ? ' is-active' : '') + '" data-color="' + c +
      '" style="background:' + c + '" role="radio" aria-checked="' + (c === color) + '" aria-label="اللون ' + c + '"></button>'
    ).join('');

    $('#iconPicker').innerHTML = ICONS.map(ic =>
      '<button type="button" class="icon-opt' + (ic === icon ? ' is-active' : '') + '" data-icon="' + ic +
      '" role="radio" aria-checked="' + (ic === icon) + '" aria-label="أيقونة" style="border-color:' +
      (ic === icon ? color : 'transparent') + '">' +
      '<svg class="ic" aria-hidden="true"><use href="#' + ic + '" xlink:href="#' + ic + '"></use></svg></button>'
    ).join('');

    // معاينة حية: المستخدم يرى شكل البند كما سيظهر في باقي الشاشات
    const name = $('#categoryName').value.trim() || 'اسم البند';
    $('#catPreview').innerHTML = catBadge({ color: color, icon: icon }) + '<b>' + escapeHtml(name) + '</b>';
  }

  $('#colorSwatches').addEventListener('click', e => {
    const b = e.target.closest('[data-color]');
    if (b) { renderCategoryEditor(b.dataset.color, $('#categoryIcon').value); buzz(10); }
  });

  $('#iconPicker').addEventListener('click', e => {
    const b = e.target.closest('[data-icon]');
    if (b) { renderCategoryEditor($('#categoryColor').value, b.dataset.icon); buzz(10); }
  });

  // الاسم يقترح أيقونة تلقائياً ما لم يكن المستخدم اختار واحدة بنفسه
  $('#categoryName').addEventListener('input', () => {
    const manual = $('#iconPicker').dataset.touched === '1';
    const icon = manual ? $('#categoryIcon').value : guessIcon($('#categoryName').value);
    renderCategoryEditor($('#categoryColor').value, icon);
  });
  $('#iconPicker').addEventListener('click', () => { $('#iconPicker').dataset.touched = '1'; });

  function openCategoryModal(id) {
    $('#categoryForm').reset();
    $('#errCategoryName').hidden = true;
    $('#categoryName').classList.remove('is-invalid');

    if (id) {
      const c = catById(id);
      if (!c) return;
      $('#categoryModalTitle').textContent = 'تعديل بند';
      $('#categoryId').value = c.id;
      $('#categoryName').value = c.name;
      $('#iconPicker').dataset.touched = '1'; // بند موجود: لا نغيّر أيقونته تلقائياً
      renderCategoryEditor(c.color, c.icon || guessIcon(c.name));
    } else {
      $('#categoryModalTitle').textContent = 'بند جديد';
      $('#categoryId').value = '';
      $('#iconPicker').dataset.touched = '';
      // لون غير مستخدم إن أمكن، حتى لا تتشابه البنود الجديدة مع القديمة
      const used = new Set(db.categories.map(x => x.color));
      const free = PALETTE.find(p => !used.has(p)) || PALETTE[db.categories.length % PALETTE.length];
      renderCategoryEditor(free, 'c-tools');
    }
    openModal('modalCategory');
  }

  $('#categoryForm').addEventListener('submit', e => {
    e.preventDefault();
    const name = $('#categoryName').value.trim();
    const id = $('#categoryId').value;

    if (!name) {
      showError('categoryName', 'errCategoryName', 'اكتب اسم البند.');
      return;
    }
    // منع التكرار: اسمان متطابقان يخربان التقارير
    const dup = db.categories.some(c => c.id !== id && c.name.trim().toLowerCase() === name.toLowerCase());
    if (dup) {
      showError('categoryName', 'errCategoryName', 'فيه بند بنفس الاسم بالفعل.');
      return;
    }
    showError('categoryName', 'errCategoryName', '');

    const color = $('#categoryColor').value;
    const icon = $('#categoryIcon').value;
    const saved = commit(d => {
      if (id) {
        const c = d.categories.find(x => x.id === id);
        if (c) { c.name = name; c.color = color; c.icon = icon; }
      } else {
        d.categories.push({ id: uid('cat'), name: name, color: color, icon: icon, archived: false, createdAt: Date.now() });
      }
    });

    if (saved) {
      requestClose();
      toast(id ? 'تم تعديل البند' : 'تم إضافة البند', 'success');
    }
  });

  async function handleDeleteCategory(id) {
    const c = catById(id);
    if (!c) return;
    const usage = categoryUsage(id);
    const used = usage.count;

    if (used > 0) {
      // القرار المالي الصحيح: لا نحذف بنداً عليه حركة، ولا نترك المستخدم عالقاً
      const choice = await confirmDialog({
        title: 'لا يمكن حذف «' + c.name + '»',
        message: 'البند مرتبط بـ ' + intFmt.format(used) + ' عملية صرف في ' +
          intFmt.format(usage.projects) + ' مشروع. حذفه معناه ضياع تصنيف هذه المبالغ في المشاريع دي كلها. ' +
          'تقدر تؤرشفه فيختفي من قوائم الإدخال وتفضل التقارير سليمة.',
        actions: [
          { label: 'أرشفة البند', value: 'archive', variant: 'btn-primary' },
          { label: 'إلغاء', value: null }
        ]
      });
      if (choice === 'archive') {
        commit(d => { const x = d.categories.find(k => k.id === id); if (x) x.archived = true; });
        toast('تمت أرشفة البند', 'success');
      }
      return;
    }

    const yes = await confirmDialog({
      title: 'حذف البند',
      message: 'هيتم حذف «' + c.name + '» نهائياً. مفيش مصروفات مرتبطة بيه في أي مشروع.',
      actions: [
        { label: 'حذف البند', value: true, variant: 'btn-danger' },
        { label: 'إلغاء', value: null }
      ]
    });
    if (yes) {
      const removed = Object.assign({}, c);
      commit(d => { d.categories = d.categories.filter(x => x.id !== id); });
      deleteWithUndo('البند «' + c.name + '»', d => { d.categories.push(removed); });
    }
  }

  /* ==========================================================
     التشفير (AES-256-GCM مع اشتقاق مفتاح PBKDF2)
     ==========================================================
     يُستخدم لملف النسخة الاحتياطية فقط، لأنه الملف الوحيد الذي
     يخرج من الجهاز ويسافر عبر واتساب أو Drive.
     ملاحظة صريحة: لا يوجد أي باب خلفي — نسيان كلمة السر = ضياع الملف.
  */
  const KDF_ITERATIONS = 210000; // توصية OWASP لـ PBKDF2-SHA256
  const textEnc = new TextEncoder();
  const textDec = new TextDecoder();

  /** crypto.subtle متاح فقط في سياق آمن (HTTPS أو localhost) */
  function cryptoReady() {
    return !!(self.crypto && self.crypto.subtle && self.isSecureContext);
  }

  function toB64(buf) {
    const bytes = new Uint8Array(buf);
    let out = '';
    // على دفعات: تمرير مصفوفة كبيرة لـ fromCharCode يفجّر المكدس
    for (let i = 0; i < bytes.length; i += 8192) {
      out += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
    }
    return btoa(out);
  }

  function fromB64(str) {
    const bin = atob(str);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  async function deriveKey(password, salt, iterations) {
    const base = await crypto.subtle.importKey('raw', textEnc.encode(password), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt: salt, iterations: iterations, hash: 'SHA-256' },
      base,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );
  }

  async function encryptEnvelope(plaintext, password) {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await deriveKey(password, salt, KDF_ITERATIONS);
    const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, key, textEnc.encode(plaintext));
    return JSON.stringify({
      app: 'shatably',
      format: 'shatably-encrypted',
      v: 1,
      kdf: 'PBKDF2-SHA256',
      iterations: KDF_ITERATIONS,
      salt: toB64(salt),
      iv: toB64(iv),
      data: toB64(cipher)
    }, null, 2);
  }

  /** يرجع النص الأصلي أو null لو كلمة السر غلط أو الملف معطوب */
  async function decryptEnvelope(envelope, password) {
    try {
      const key = await deriveKey(password, fromB64(envelope.salt), envelope.iterations || KDF_ITERATIONS);
      const plain = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: fromB64(envelope.iv) }, key, fromB64(envelope.data)
      );
      return textDec.decode(plain);
    } catch (err) {
      return null; // GCM بيفشل تلقائياً لو الملف اتعدّل أو المفتاح غلط
    }
  }

  /* ---------------------- نافذة كلمة السر ---------------------- */
  function promptPassword(opts) {
    return new Promise(resolve => {
      let settled = false;
      const finish = v => { if (!settled) { settled = true; resolve(v); } };

      const setMode = opts.mode === 'set';
      $('#pwTitle').textContent = setMode ? 'كلمة سر للنسخة الاحتياطية' : 'فتح النسخة المشفّرة';
      $('#pwHint').textContent = setMode
        ? 'اختر كلمة سر لن تنساها. الملف مشفّر بالكامل ولا توجد أي طريقة لفتحه بدونها.'
        : 'اكتب كلمة السر التي شُفّر بها هذا الملف.';
      $('#pwConfirmField').hidden = !setMode;
      $('#pwInput').value = '';
      $('#pwConfirm').value = '';
      $('#errPw').hidden = true;
      $('#pwInput').classList.remove('is-invalid');

      const form = $('#pwForm');
      const onSubmit = e => {
        e.preventDefault();
        const pw = $('#pwInput').value;
        if (pw.length < 6) {
          showError('pwInput', 'errPw', 'كلمة السر لازم تكون ٦ حروف على الأقل.');
          return;
        }
        if (setMode && pw !== $('#pwConfirm').value) {
          showError('pwInput', 'errPw', 'كلمتا السر غير متطابقتين.');
          return;
        }
        form.removeEventListener('submit', onSubmit);
        finish(pw);
        requestClose();
      };
      form.addEventListener('submit', onSubmit);

      modalHooks.modalPassword = () => { form.removeEventListener('submit', onSubmit); finish(null); };
      openModal('modalPassword');
    });
  }

  /* ==========================================================
     التصدير والاستيراد
     ========================================================== */
  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    /* سفاري على iOS بيتجاهل download تماماً وبيفتح الملف في نفس التبويب،
       فنفتحه في تبويب جديد على الأقل عشان التطبيق ما يضيعش من تحت المستخدم. */
    if (IS_IOS) { a.target = '_blank'; a.rel = 'noopener'; }
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  /* ==========================================================
     تسليم الملفات — الطبقة الحرجة على iOS
     ==========================================================
     المشكلتان اللتان تحلهما هذه الدالة:
     ١. خاصية download غير مدعومة في سفاري iOS، فزر «تصدير» كان
        بيبان إنه اشتغل والملف مش موجود في أي مكان — أسوأ فشل ممكن
        في تطبيق مالي: المستخدم يفتكر إن عنده نسخة احتياطية وهي مش موجودة.
     ٢. navigator.share لازم يتنادى داخل ضغطة مستخدم «حيّة». بعد نافذة
        كلمة السر أو أي await طويل بيبقى التفعيل انتهى ويرمي NotAllowedError.
     الحل: نجهّز الملف أولاً، ثم نعرض نافذة فيها أزرار — كل زر ضغطة جديدة.
  */
  let deliverPayload = null;

  function fmtBytes(n) {
    if (n < 1024) return n + ' بايت';
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' ك.ب';
    return (n / 1048576).toFixed(2) + ' م.ب';
  }

  /**
   * يعرض نافذة حفظ الملف بعد ما يكون المحتوى جاهزاً بالفعل.
   * @param {{text:string,name:string,type:string}} file
   * @param {Function} [onSaved] تُستدعى عند نجاح الحفظ فعلياً (لتسجيل تاريخ آخر نسخة)
   */
  function deliverFile(file, onSaved) {
    deliverPayload = { file: file, onSaved: onSaved || function () {} };
    $('#deliverName').textContent = file.name;
    $('#deliverSize').textContent = fmtBytes(new Blob([file.text]).size);
    let canShare = false;
    try {
      canShare = !!(navigator.canShare && navigator.canShare({
        files: [new File(['x'], 'a.txt', { type: 'text/plain' })]
      }));
    } catch (e) { canShare = false; }

    $('#deliverIosTip').hidden = !IS_IOS;
    /* على iOS التنزيل غير موثوق، فنخفي زره حتى لا يظن المستخدم إنه نجح.
       الاستثناء: iOS قديم لا يدعم مشاركة الملفات — ساعتها التنزيل
       (اللي بيفتح الملف في تبويب) أحسن من ولا حاجة. */
    $('#btnDeliverDownload').hidden = IS_IOS && canShare;
    $('#btnDeliverShare').hidden = !canShare;
    $('#deliverHint').textContent = canShare
      ? 'الملف جاهز. اختار طريقة الحفظ — «مشاركة» أضمن طريقة على الموبايل.'
      : 'الملف جاهز. المشاركة غير مدعومة في هذا المتصفح، استخدم التنزيل أو انسخ المحتوى.';
    /* دقة توقيت مهمة: نافذة كلمة السر بتتقفل عن طريق history.back()،
       والحدث ده بيوصل متأخراً شوية. لو فتحنا نافذة التسليم فوراً،
       الـ popstate المعلّق كان هيقفلها هي بدل نافذة كلمة السر.
       فبننتظر لحد ما مكدّس النوافذ يفضى فعلاً. */
    let tries = 0;
    (function openWhenFree() {
      if (!modalStack.length || tries++ > 40) { openModal('modalDeliver'); return; }
      setTimeout(openWhenFree, 50);
    })();
  }

  $('#btnDeliverShare').addEventListener('click', async () => {
    if (!deliverPayload) return;
    const f = deliverPayload.file;
    const fileObj = new File([f.text], f.name, { type: f.type.split(';')[0] });
    try {
      await navigator.share({ files: [fileObj], title: f.name });
      deliverPayload.onSaved();
      buzz(22);
      requestClose();
      toast('تم حفظ الملف', 'success');
    } catch (err) {
      if (err && err.name === 'AbortError') return; // إلغاء المستخدم ليس خطأً
      toast('تعذّرت المشاركة. جرّب «نسخ محتوى الملف» والصقه في ملاحظة.', 'error', 6000);
    }
  });

  $('#btnDeliverDownload').addEventListener('click', () => {
    if (!deliverPayload) return;
    const f = deliverPayload.file;
    downloadBlob(new Blob([f.text], { type: f.type }), f.name);
    deliverPayload.onSaved();
    requestClose();
    toast('تم تنزيل الملف', 'success');
  });

  $('#btnDeliverCopy').addEventListener('click', async () => {
    if (!deliverPayload) return;
    try {
      await navigator.clipboard.writeText(deliverPayload.file.text);
      deliverPayload.onSaved();
      toast('تم نسخ المحتوى. الصقه في ملاحظة واحفظها.', 'success', 6000);
    } catch (err) {
      toast('المتصفح رفض النسخ. استخدم المشاركة بدلاً منه.', 'error', 5000);
    }
  });

  function stamp() { return todayISO(); }

  function backupPayload() {
    return JSON.stringify(
      Object.assign({}, db, { exportedAt: new Date().toISOString(), app: 'shatably' }), null, 2
    );
  }

  /**
   * يبني ملف النسخة الاحتياطية، مشفّراً لو المستخدم مفعّل الخيار.
   * يرجع null لو ألغى المستخدم إدخال كلمة السر.
   */
  async function buildBackupFile() {
    const plain = backupPayload();
    if (!db.settings.encryptBackups) {
      return { text: plain, name: 'shatably-backup-' + stamp() + '.json', type: 'application/json;charset=utf-8' };
    }
    if (!cryptoReady()) {
      toast('التشفير يحتاج اتصالاً آمناً (https). تم إيقافه مؤقتاً.', 'error', 6000);
      return { text: plain, name: 'shatably-backup-' + stamp() + '.json', type: 'application/json;charset=utf-8' };
    }
    const pw = await promptPassword({ mode: 'set' });
    if (pw === null) return null;
    const text = await encryptEnvelope(plain, pw);
    return { text: text, name: 'shatably-backup-' + stamp() + '.enc.json', type: 'application/json;charset=utf-8' };
  }

  /**
   * أهم زر في التطبيق من ناحية أمان البيانات.
   * التنزيل العادي بيرمي الملف في مجلد Downloads وينساه المستخدم،
   * فبنستخدم مشاركة أندرويد لإرساله مباشرة لواتساب أو Drive.
   */
  async function shareBackup() {
    const built = await buildBackupFile();
    if (!built) return; // المستخدم ألغى
    deliverFile(built, () => { commit(d => { d.meta.lastBackupAt = Date.now(); }); });
  }

  /* التصدير والمشاركة بقوا مسار واحد: الاتنين بيوصلوا لنافذة تسليم الملف.
     قرار معماري اتخذته: توحيد المسارين بدل ما نسيب زر «تصدير» يفشل صامتاً
     على iOS. المستخدم بيختار طريقة الحفظ بنفسه بدل ما نخمّن نيابة عنه. */
  async function exportJson() { return shareBackup(); }

  /** تهيئة خلية CSV مع الهروب من علامات الاقتباس */
  function csvCell(v) {
    const s = String(v == null ? '' : v);
    return '"' + s.replace(/"/g, '""') + '"';
  }

  /** اسم ملف آمن من اسم المشروع (بدون رموز تكسر أنظمة الملفات) */
  function safeFileName(s) {
    return String(s || '').replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, '-').slice(0, 40) || 'project';
  }

  /**
   * تصدير CSV. الافتراضي: المشروع النشط فقط.
   * عمود «المشروع» موجود دايماً حتى لو صدّرت مشروعاً واحداً، عشان لو
   * جمّعت أكتر من ملف في إكسل تفضل الصفوف متمايزة.
   */
  function exportCsv(kind, allProjects) {
    const scope = allProjects ? db.projects : [pj()];
    let head, rows, name;

    if (kind === 'inflows') {
      head = ['المشروع', 'التاريخ', 'المصدر', 'المبلغ', 'ملاحظات'];
      rows = [];
      scope.forEach(p => p.inflows.slice().sort((a, b) => (a.date < b.date ? 1 : -1))
        .forEach(i => rows.push([p.name, i.date, i.source, (i.amountMinor / 100).toFixed(2), i.notes])));
      name = 'shatably-inflows-' + (allProjects ? 'all' : safeFileName(pj().name)) + '-' + stamp() + '.csv';
    } else {
      head = ['المشروع', 'التاريخ', 'البند', 'نوع المصروف', 'المبلغ', 'المستلم', 'ملاحظات'];
      rows = [];
      scope.forEach(p => p.expenses.slice().sort((a, b) => (a.date < b.date ? 1 : -1)).forEach(e => {
        const c = catById(e.categoryId);
        rows.push([p.name, e.date, c ? c.name : 'غير مصنّف', TYPE_LABELS[e.type],
          (e.amountMinor / 100).toFixed(2), e.payee, e.notes]);
      }));
      name = 'shatably-expenses-' + (allProjects ? 'all' : safeFileName(pj().name)) + '-' + stamp() + '.csv';
    }

    if (!rows.length) { toast('مفيش بيانات للتصدير', 'error'); return; }

    const body = [head].concat(rows).map(r => r.map(csvCell).join(',')).join('\r\n');
    // BOM ضروري حتى يقرأ Excel الحروف العربية بشكل سليم
    deliverFile({ text: '\uFEFF' + body, name: name, type: 'text/csv;charset=utf-8' });
  }

  /* الملف ممكن يكون من نسخة قديمة (مسطّح) أو جديدة (فيه projects).
     الاتنين مقبولين، وreconcile هي المسؤولة عن التوحيد. */
  function validateImport(obj) {
    if (!obj || typeof obj !== 'object') return 'الملف غير صالح.';
    const v2 = Array.isArray(obj.projects);
    const v1 = Array.isArray(obj.expenses) && Array.isArray(obj.inflows);
    if (!v2 && !v1) return 'الملف لا يحتوي على بيانات شطبلي.';
    if (!Array.isArray(obj.categories)) return 'الملف ناقص قائمة البنود.';
    return null;
  }

  /**
   * الدمج: البنود تتطابق بالاسم لتفادي تكرارها، والمشاريع تتطابق
   * بالمعرّف ثم بالاسم. السجل الموجود مسبقاً بنفس المعرّف بيتجاهل،
   * فتقدر تدمج نفس الملف مرتين من غير ما تتضاعف الأرقام.
   */
  function mergeInto(target, incoming) {
    const nameMap = new Map();
    target.categories.forEach(c => nameMap.set(c.name.trim().toLowerCase(), c.id));
    const idRemap = new Map();

    incoming.categories.forEach(c => {
      const key = c.name.trim().toLowerCase();
      if (nameMap.has(key)) {
        idRemap.set(c.id, nameMap.get(key));
      } else if (target.categories.some(x => x.id === c.id)) {
        const fresh = Object.assign({}, c, { id: uid('cat') });
        target.categories.push(fresh);
        nameMap.set(key, fresh.id);
        idRemap.set(c.id, fresh.id);
      } else {
        target.categories.push(c);
        nameMap.set(key, c.id);
        idRemap.set(c.id, c.id);
      }
    });

    const remap = e => Object.assign({}, e, { categoryId: idRemap.get(e.categoryId) || e.categoryId });
    let added = 0, newProjects = 0;

    incoming.projects.forEach(inc => {
      let host = target.projects.find(p => p.id === inc.id) ||
                 target.projects.find(p => p.name.trim().toLowerCase() === inc.name.trim().toLowerCase());

      if (!host) {
        host = Object.assign({}, inc, {
          expenses: inc.expenses.map(remap),
          inflows: inc.inflows.slice()
        });
        // معرّف متصادم مع مشروع تاني: نولّد واحداً جديداً
        if (target.projects.some(p => p.id === host.id)) host.id = uid('prj');
        target.projects.push(host);
        added += host.expenses.length + host.inflows.length;
        newProjects++;
        return;
      }

      inc.expenses.forEach(e => {
        if (host.expenses.some(x => x.id === e.id)) return;
        host.expenses.push(remap(e));
        added++;
      });
      inc.inflows.forEach(i => {
        if (host.inflows.some(x => x.id === i.id)) return;
        host.inflows.push(i);
        added++;
      });
      host.updatedAt = Date.now();
    });

    if (!target.activeProjectId && target.projects.length) {
      target.activeProjectId = target.projects[0].id;
    }
    return { added: added, newProjects: newProjects };
  }

  async function handleImportFile(file) {
    let parsed;
    try {
      parsed = JSON.parse(await file.text());
    } catch (err) {
      toast('تعذّرت قراءة الملف — تأكد أنه ملف JSON سليم.', 'error', 5000);
      return;
    }

    // ملف مشفّر: نطلب كلمة السر ونفك التشفير قبل أي تحقق آخر
    if (parsed && parsed.format === 'shatably-encrypted') {
      if (!cryptoReady()) {
        toast('فك التشفير يحتاج اتصالاً آمناً (https).', 'error', 6000);
        return;
      }
      const pw = await promptPassword({ mode: 'enter' });
      if (pw === null) return;
      const plain = await decryptEnvelope(parsed, pw);
      if (plain === null) {
        toast('كلمة السر غير صحيحة أو الملف تالف.', 'error', 6000);
        return;
      }
      try {
        parsed = JSON.parse(plain);
      } catch (err) {
        toast('محتوى الملف المشفّر غير سليم.', 'error', 5000);
        return;
      }
    }
    const problem = validateImport(parsed);
    if (problem) { toast(problem, 'error', 5000); return; }

    const incoming = reconcile(parsed);
    const incExp = incoming.projects.reduce((a, p) => a + p.expenses.length, 0);
    const incInf = incoming.projects.reduce((a, p) => a + p.inflows.length, 0);
    const choice = await confirmDialog({
      title: 'استعادة البيانات',
      message: 'الملف يحتوي على ' + intFmt.format(incoming.projects.length) + ' مشروع و' +
        intFmt.format(incExp) + ' مصروف و' + intFmt.format(incInf) + ' دفعة. اختر طريقة الاستعادة. ' +
        'الاستبدال يمسح كل المشاريع الحالية على هذا الجهاز.',
      actions: [
        { label: 'دمج مع البيانات الحالية', value: 'merge', variant: 'btn-primary' },
        { label: 'استبدال كل البيانات', value: 'replace', variant: 'btn-danger-outline' },
        { label: 'إلغاء', value: null }
      ]
    });

    if (!choice) return;
    takeSnapshot(); // لقطة أمان قبل أي عملية مدمّرة

    if (choice === 'replace') {
      const ok = commit(d => {
        d.categories = incoming.categories;
        d.projects = incoming.projects;
        d.activeProjectId = incoming.activeProjectId;
        d.settings = Object.assign(d.settings, incoming.settings);
        d.company = Object.assign(d.company, incoming.company);
      });
      if (ok) {
        db = reconcile(db); persist(db); renderAll(); applyTheme(); syncViewFromHash();
        toast('تم استبدال البيانات بنجاح', 'success');
      }
    } else {
      let res = { added: 0, newProjects: 0 };
      const ok = commit(d => { res = mergeInto(d, incoming); });
      if (ok) {
        db = reconcile(db); persist(db); renderAll();
        toast('تم الدمج — أُضيف ' + intFmt.format(res.added) + ' سجل' +
          (res.newProjects ? ' و' + intFmt.format(res.newProjects) + ' مشروع جديد' : ''), 'success', 5000);
      }
    }
  }

  async function restoreSnapshot() {
    let snap = null;
    try { snap = JSON.parse(localStorage.getItem(SNAPSHOT_KEY) || 'null'); } catch (e) { snap = null; }
    if (!snap || !snap.data) { toast('مفيش لقطة تلقائية محفوظة', 'error'); return; }

    const yes = await confirmDialog({
      title: 'استرجاع اللقطة التلقائية',
      message: 'هيتم استرجاع نسخة محفوظة بتاريخ ' + fmtDate(todayISO(new Date(snap.at))) + ' واستبدال البيانات الحالية.',
      actions: [
        { label: 'استرجاع', value: true, variant: 'btn-primary' },
        { label: 'إلغاء', value: null }
      ]
    });
    if (!yes) return;

    const current = JSON.parse(JSON.stringify(db));
    db = reconcile(snap.data);
    if (persist(db)) {
      try { localStorage.setItem(SNAPSHOT_KEY, JSON.stringify({ at: Date.now(), data: current })); } catch (e) {}
      renderAll(); applyTheme(); syncViewFromHash();
      toast('تم الاسترجاع', 'success');
    } else {
      db = current;
      renderAll();
    }
  }

  async function wipeAll() {
    const choice = await confirmDialog({
      title: 'مسح كل البيانات',
      message: 'هيتم مسح كل المشاريع بمصروفاتها ودفعاتها، وكل البنود، وهوية الشركة، من هذا الجهاز. ' +
        'العملية لا يمكن التراجع عنها إلا من نسخة احتياطية.',
      actions: [
        { label: 'صدّر نسخة احتياطية أولاً', value: 'export', variant: 'btn-primary' },
        { label: 'مسح كل شيء نهائياً', value: 'wipe', variant: 'btn-danger' },
        { label: 'إلغاء', value: null }
      ]
    });

    if (choice === 'export') { exportJson(); return; }
    if (choice !== 'wipe') return;

    takeSnapshot();
    db = defaultDb();
    persist(db);
    renderAll();
    applyTheme();
    goto('projects');
    toast('تم مسح البيانات. تقدر تسترجع آخر لقطة من الإعدادات.', 'success', 7000);
  }

  /* ==========================================================
     ربط الأحداث
     ========================================================== */
  $$('[data-goto]').forEach(el => el.addEventListener('click', () => goto(el.dataset.goto)));
  $('#fabAdd').addEventListener('click', () => openExpenseModal());
  $('#btnAddInflow').addEventListener('click', () => openInflowModal());
  $('#btnAddCategory').addEventListener('click', () => openCategoryModal());

  // البحث مع تأخير بسيط حتى لا نعيد الرسم مع كل حرف
  let searchTimer = null;
  $('#searchInput').addEventListener('input', e => {
    clearTimeout(searchTimer);
    const v = e.target.value;
    searchTimer = setTimeout(() => { ui.search = v; renderLog(); }, 140);
  });

  $('#filterCategory').addEventListener('change', e => { ui.filterCategory = e.target.value; renderLog(); });

  /* ---------------------- نطاق التاريخ ---------------------- */
  function syncRangeInputs() {
    $('#filterFrom').value = ui.filterFrom;
    $('#filterTo').value = ui.filterTo;
    $$('[data-range]').forEach(b => b.classList.toggle('is-active', b.dataset.range === ui.activeRange));
  }

  $('#filterFrom').addEventListener('change', e => {
    ui.filterFrom = /^\d{4}-\d{2}-\d{2}$/.test(e.target.value) ? e.target.value : '';
    ui.activeRange = 'custom';
    syncRangeInputs();
    renderLog();
  });

  $('#filterTo').addEventListener('change', e => {
    ui.filterTo = /^\d{4}-\d{2}-\d{2}$/.test(e.target.value) ? e.target.value : '';
    ui.activeRange = 'custom';
    syncRangeInputs();
    renderLog();
  });

  /** يرجع [from, to] لاختصار جاهز */
  function rangeFor(key) {
    const now = new Date();
    const y = now.getFullYear(), m = now.getMonth();
    if (key === 'month') {
      return [todayISO(new Date(y, m, 1)), todayISO(new Date(y, m + 1, 0))];
    }
    if (key === 'prev') {
      return [todayISO(new Date(y, m - 1, 1)), todayISO(new Date(y, m, 0))];
    }
    if (key === 'days30') {
      const from = new Date(); from.setDate(from.getDate() - 29);
      return [todayISO(from), todayISO(now)];
    }
    if (key === 'year') {
      return [todayISO(new Date(y, 0, 1)), todayISO(new Date(y, 11, 31))];
    }
    return ['', ''];
  }

  $$('[data-range]').forEach(btn => btn.addEventListener('click', () => {
    const key = btn.dataset.range;
    const r = rangeFor(key);
    ui.filterFrom = r[0];
    ui.filterTo = r[1];
    ui.activeRange = key;
    syncRangeInputs();
    renderLog();
    buzz(10);
  }));

  $$('[data-type-filter]').forEach(b => b.addEventListener('click', () => {
    ui.filterType = b.dataset.typeFilter;
    $$('[data-type-filter]').forEach(x => x.classList.toggle('is-active', x === b));
    renderLog();
  }));

  $('#filterClear').addEventListener('click', () => {
    ui.search = ''; ui.filterCategory = 'all'; ui.filterType = 'all';
    ui.filterFrom = ''; ui.filterTo = ''; ui.activeRange = 'all';
    $('#searchInput').value = '';
    $('#filterCategory').value = 'all';
    $$('[data-type-filter]').forEach(x => x.classList.toggle('is-active', x.dataset.typeFilter === 'all'));
    syncRangeInputs();
    renderLog();
  });

  $('#periodSelect').addEventListener('change', e => {
    ui.period = e.target.value;
    renderReports();
  });

  /* ==========================================================
     الطباعة والإرسال
     ==========================================================
     رأس المطبوع عنصر واحد مخفي على الشاشة وبيظهر في الطباعة فقط،
     وبيتعبّى قبل كل استدعاء لـ print() حسب نوع المستند (تقرير
     تحليلي أو كشف حساب تفصيلي).
  */

  /** ترويسة موحّدة: شعار الشركة واسمها + بيانات المشروع + نطاق المستند */
  function fillPrintHeader(kind, scopeText) {
    const p = pj();
    const co = db.company;

    $('#printCompany').textContent = co.name || 'شطبلي';
    $('#printCompanyMeta').textContent = co.phone || '';
    $('#printTitle').textContent = kind;
    $('#printProject').textContent = p.name || '—';

    const meta = [];
    if (p.client) meta.push('العميل: ' + p.client);
    if (p.location) meta.push('الموقع: ' + p.location);
    if (p.startDate) meta.push('تاريخ البدء: ' + fmtDatePrint(p.startDate));
    if (p.status === 'archived') meta.push('مؤرشف — صُفّي في ' + fmtDatePrint(todayISO(new Date(p.closedAt || p.updatedAt))));
    $('#printProjectMeta').textContent = meta.join(' • ');

    $('#printScope').textContent = scopeText;
    $('#printDate').textContent = 'تاريخ الطباعة: ' + fmtDatePrint(todayISO());

    const t = totals();
    $('#printInflows').textContent = fmtMoney(t.inflows);
    $('#printExpenses').textContent = fmtMoney(t.expenses);
    $('#printBalanceLabel').textContent = t.balance < 0 ? 'العجز' : 'المتبقي';
    $('#printBalance').textContent = fmtMoney(Math.abs(t.balance));

    const note = $('#printNote');
    if (p.status === 'archived' && p.closingNote) {
      note.hidden = false;
      note.textContent = 'ملاحظة التصفية: ' + p.closingNote;
    } else { note.hidden = true; }
  }

  /** وصف نطاق السجل الحالي بالكلام — يظهر في المطبوع وفي الرسالة */
  /** وصف نطاق التاريخ بالكلام، أو سلسلة فاضية لو مفيش حدود */
  function dateRangeText() {
    if (ui.filterFrom && ui.filterTo) return 'من ' + fmtDatePrint(ui.filterFrom) + ' إلى ' + fmtDatePrint(ui.filterTo);
    if (ui.filterFrom) return 'من ' + fmtDatePrint(ui.filterFrom) + ' حتى تاريخه';
    if (ui.filterTo) return 'حتى ' + fmtDatePrint(ui.filterTo);
    return '';
  }

  function logScopeText() {
    const bits = [];
    const range = dateRangeText();
    if (range) bits.push('الفترة: ' + range);
    if (ui.filterCategory !== 'all') {
      const c = catById(ui.filterCategory);
      if (c) bits.push('بند: ' + c.name);
    }
    if (ui.filterType !== 'all') bits.push('نوع: ' + TYPE_LABELS[ui.filterType]);
    if (ui.search.trim()) bits.push('بحث: ' + ui.search.trim());
    return bits.length ? 'كشف مُصفّى — ' + bits.join(' • ') : 'كل عمليات الصرف المسجّلة';
  }

  /** ملخص نصي جاهز للإرسال — أسرع من مشاركة صورة أو ملف */
  function reportSummaryText() {
    const t = totals();
    const list = periodExpenses();
    const total = sumMinor(list);
    const p = pj();
    const co = (db.company.name || '').trim();

    const map = new Map();
    list.forEach(e => {
      const c = catById(e.categoryId);
      if (!c) return;
      map.set(c.name, (map.get(c.name) || 0) + e.amountMinor);
    });
    const lines = Array.from(map.entries()).sort((a, b) => b[1] - a[1])
      .map(r => '• ' + r[0] + ': ' + fmtMoney(r[1]) + ' (' + ((r[1] / total) * 100).toFixed(0) + '٪)');

    return [
      (co ? co + '\n' : '') + 'ملخص مصروفات التشطيب — ' + (p.name || 'مشروع'),
      [p.client, p.location].filter(Boolean).join(' • '),
      'الفترة: ' + (ui.period === 'all' ? 'كل الفترات' : monthLabel(ui.period)),
      '',
      'إجمالي الدفعات: ' + fmtMoney(t.inflows),
      'إجمالي المصروفات: ' + fmtMoney(t.expenses),
      (t.balance < 0 ? 'العجز: ' : 'المتبقي: ') + fmtMoney(Math.abs(t.balance)),
      '',
      'التوزيع على البنود' + (ui.period === 'all' ? '' : ' لهذا الشهر') + ':',
      lines.length ? lines.join('\n') : 'لا توجد مصروفات في هذه الفترة.',
      '',
      'حُرّر بواسطة تطبيق شطبلي'
    ].filter(line => line !== null && line !== undefined).join('\n');
  }

  /**
   * كشف حساب تفصيلي بالنص للسجل المعروض حالياً.
   * سقف ٤٠ سطراً مقصود: رسالة واتساب بمئتي سطر بتتقطع عند الاستقبال،
   * والأفضل ساعتها ملف PDF من زر الطباعة.
   */
  const SHARE_ROWS_MAX = 40;

  function logStatementText() {
    const list = filteredExpenses();
    const p = pj();
    const co = (db.company.name || '').trim();
    const total = sumMinor(list);
    const shown = list.slice(0, SHARE_ROWS_MAX);

    const rows = shown.map(e => {
      const c = catById(e.categoryId);
      return '• ' + fmtDatePrint(e.date) + ' — ' + (c ? c.name : 'غير مصنّف') +
        (e.payee ? ' — ' + e.payee : '') +
        ' — ' + fmtMoney(e.amountMinor) +
        ' (' + (e.type === 'materials' ? 'خامات' : 'مصنعية') + ')';
    });

    const head = [
      (co ? co + '\n' : '') + 'كشف حساب — ' + (p.name || 'مشروع'),
      [p.client, p.location].filter(Boolean).join(' • '),
      logScopeText(),
      'عدد العمليات: ' + intFmt.format(list.length) + ' • الإجمالي: ' + fmtMoney(total),
      ''
    ].filter(Boolean);

    const tail = list.length > SHARE_ROWS_MAX
      ? ['', 'تم عرض أول ' + intFmt.format(SHARE_ROWS_MAX) + ' عملية من ' +
         intFmt.format(list.length) + '. للكشف الكامل استخدم زر الطباعة وشارك ملف PDF.']
      : [];

    return head.concat(rows.length ? rows : ['لا توجد عمليات مطابقة.'])
      .concat(tail)
      .concat(['', 'تاريخ الكشف: ' + fmtDatePrint(todayISO()), 'حُرّر بواسطة تطبيق شطبلي'])
      .join('\n');
  }

  /** إرسال نص عبر مشاركة النظام، مع النسخ للحافظة كخطة بديلة */
  async function shareText(text, okMsg) {
    if (navigator.share) {
      try { await navigator.share({ text: text }); return; }
      catch (err) { if (err && err.name === 'AbortError') return; }
    }
    try {
      await navigator.clipboard.writeText(text);
      toast(okMsg, 'success', 5000);
    } catch (err) {
      toast('تعذّرت المشاركة على هذا المتصفح.', 'error');
    }
  }

  function guardHasProject() {
    if (hasProject()) return true;
    toast('اختر مشروعاً أولاً.', 'error');
    goto('projects');
    return false;
  }

  /* ----------------------------------------------------------
     مستند الطباعة
     ----------------------------------------------------------
     قرار معماري: مش بنطبع بطاقات الشاشة. البطاقات مصمّمة لإصبع على
     شاشة ٣٦٠ بكسل — مساحات كبيرة وأشرطة ملوّنة وتفاصيل واحدة تحت
     التانية — وعلى ورقة A4 بتطلع مبعثرة وبتاكل صفحات بلا داعٍ.
     فبنبني مستنداً منفصلاً بجداول حقيقية، والألوان بتبقى مربع تمييز
     صغير جنب اسم البند بدل ما تكون خلفيات تشرب حبر.
  */

  const money = v => escapeHtml(fmtMoney(v, false));   // بدون رمز العملة: الرمز في رأس العمود
  const cur = () => escapeHtml(db.settings.currency);

  /** مربع لون البند + اسمه في خلية واحدة */
  function catCell(c) {
    const color = c ? c.color : '#8A94A6';
    const name = c ? c.name : 'غير مصنّف';
    return '<span class="pt-dot" style="background:' + escapeHtml(color) + '"></span>' + escapeHtml(name);
  }

  /** جدول توزيع البنود مع صف إجمالي */
  function tableCategories(list, total) {
    const map = new Map();
    list.forEach(e => {
      const row = map.get(e.categoryId) || { cat: catById(e.categoryId), total: 0, count: 0 };
      row.total += e.amountMinor; row.count += 1;
      map.set(e.categoryId, row);
    });
    const rows = Array.from(map.values()).sort((a, b) => b.total - a.total);
    if (!rows.length) return '<p class="pt-empty">لا توجد مصروفات في هذا النطاق.</p>';

    const body = rows.map(r =>
      '<tr>' +
        '<td>' + catCell(r.cat) + '</td>' +
        '<td class="pt-num">' + intFmt.format(r.count) + '</td>' +
        '<td class="pt-num">' + money(r.total) + '</td>' +
        '<td class="pt-num">' + ((r.total / total) * 100).toFixed(1) + '٪</td>' +
      '</tr>').join('');

    return '<table class="ptable">' +
      '<caption>توزيع المصروف على البنود</caption>' +
      '<thead><tr><th>البند</th><th class="pt-num">العمليات</th>' +
        '<th class="pt-num">المبلغ (' + cur() + ')</th><th class="pt-num">النسبة</th></tr></thead>' +
      '<tbody>' + body + '</tbody>' +
      '<tfoot><tr><th>الإجمالي</th>' +
        '<td class="pt-num">' + intFmt.format(list.length) + '</td>' +
        '<td class="pt-num">' + money(total) + '</td>' +
        '<td class="pt-num">١٠٠٪</td></tr></tfoot>' +
    '</table>';
  }

  /** جدول خامات مقابل مصنعية */
  function tableTypes(list, total) {
    if (!total) return '';
    const materials = sumMinor(list.filter(e => e.type === 'materials'));
    const labor = total - materials;
    const row = (label, v) => '<tr><td>' + label + '</td>' +
      '<td class="pt-num">' + money(v) + '</td>' +
      '<td class="pt-num">' + ((v / total) * 100).toFixed(1) + '٪</td></tr>';

    return '<table class="ptable ptable-narrow">' +
      '<caption>خامات مقابل مصنعية</caption>' +
      '<thead><tr><th>النوع</th><th class="pt-num">المبلغ (' + cur() + ')</th><th class="pt-num">النسبة</th></tr></thead>' +
      '<tbody>' + row('خامات ومواد', materials) + row('مصنعية وأيدي عاملة', labor) + '</tbody>' +
      '<tfoot><tr><th>الإجمالي</th><td class="pt-num">' + money(total) + '</td><td class="pt-num">١٠٠٪</td></tr></tfoot>' +
    '</table>';
  }

  /** جدول الصرف شهرياً (كل شهور المشروع، مش آخر ٦ زي الشاشة) */
  function tableMonths() {
    const months = activeMonths().slice().reverse();
    if (months.length < 2) return '';
    let sum = 0;
    const body = months.map(m => {
      const v = sumMinor(pj().expenses.filter(e => monthOf(e.date) === m));
      sum += v;
      return '<tr><td>' + escapeHtml(monthLabel(m)) + '</td><td class="pt-num">' + money(v) + '</td></tr>';
    }).join('');

    return '<table class="ptable ptable-narrow">' +
      '<caption>الصرف شهرياً</caption>' +
      '<thead><tr><th>الشهر</th><th class="pt-num">المبلغ (' + cur() + ')</th></tr></thead>' +
      '<tbody>' + body + '</tbody>' +
      '<tfoot><tr><th>الإجمالي</th><td class="pt-num">' + money(sum) + '</td></tr></tfoot>' +
    '</table>';
  }

  /** جدول المستلمين */
  function tablePayees(list) {
    const map = new Map();
    list.forEach(e => {
      const k = (e.payee || '').trim();
      if (k) map.set(k, (map.get(k) || 0) + e.amountMinor);
    });
    const rows = Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
    if (!rows.length) return '';
    const shown = rows.slice(0, 10);
    const sum = shown.reduce((a, r) => a + r[1], 0);

    return '<table class="ptable ptable-narrow">' +
      '<caption>أكبر المستلمين' + (rows.length > 10 ? ' (أعلى ١٠)' : '') + '</caption>' +
      '<thead><tr><th>المستلم</th><th class="pt-num">المبلغ (' + cur() + ')</th></tr></thead>' +
      '<tbody>' + shown.map(r =>
        '<tr><td>' + escapeHtml(r[0]) + '</td><td class="pt-num">' + money(r[1]) + '</td></tr>').join('') + '</tbody>' +
      '<tfoot><tr><th>إجمالي المعروض</th><td class="pt-num">' + money(sum) + '</td></tr></tfoot>' +
    '</table>';
  }

  /** كشف الحساب التفصيلي: صف لكل عملية + إجمالي أسفل الجدول */
  function tableStatement(list) {
    if (!list.length) return '<p class="pt-empty">لا توجد عمليات مطابقة للتصفية الحالية.</p>';
    const total = sumMinor(list);

    const body = list.map(e => {
      const c = catById(e.categoryId);
      return '<tr>' +
        '<td class="pt-date">' + escapeHtml(fmtDatePrint(e.date)) + '</td>' +
        '<td>' + catCell(c) + '</td>' +
        '<td>' + (e.type === 'materials' ? 'خامات' : 'مصنعية') + '</td>' +
        '<td>' + escapeHtml(e.payee || '—') +
          (e.notes ? '<span class="pt-note">' + escapeHtml(e.notes) + '</span>' : '') + '</td>' +
        '<td class="pt-num">' + money(e.amountMinor) + '</td>' +
      '</tr>';
    }).join('');

    return '<table class="ptable ptable-statement">' +
      '<caption>تفصيل عمليات الصرف</caption>' +
      '<thead><tr><th>التاريخ</th><th>البند</th><th>النوع</th><th>المستلم / البيان</th>' +
        '<th class="pt-num">المبلغ (' + cur() + ')</th></tr></thead>' +
      '<tbody>' + body + '</tbody>' +
      '<tfoot><tr><th colspan="4">الإجمالي — ' + intFmt.format(list.length) + ' عملية</th>' +
        '<td class="pt-num">' + money(total) + '</td></tr></tfoot>' +
    '</table>';
  }

  /** جدول الدفعات: يظهر في التقرير التحليلي لأنه أساس رقم الميزانية */
  function tableInflows() {
    const list = pj().inflows.slice().sort((a, b) => (a.date < b.date ? 1 : -1));
    if (!list.length) return '';
    const total = sumMinor(list);

    return '<table class="ptable">' +
      '<caption>دفعات الميزانية</caption>' +
      '<thead><tr><th>التاريخ</th><th>المصدر / البيان</th><th class="pt-num">المبلغ (' + cur() + ')</th></tr></thead>' +
      '<tbody>' + list.map(i =>
        '<tr><td class="pt-date">' + escapeHtml(fmtDatePrint(i.date)) + '</td>' +
        '<td>' + escapeHtml(i.source || '—') +
          (i.notes ? '<span class="pt-note">' + escapeHtml(i.notes) + '</span>' : '') + '</td>' +
        '<td class="pt-num">' + money(i.amountMinor) + '</td></tr>').join('') + '</tbody>' +
      '<tfoot><tr><th colspan="2">إجمالي الدفعات — ' + intFmt.format(list.length) + ' دفعة</th>' +
        '<td class="pt-num">' + money(total) + '</td></tr></tfoot>' +
    '</table>';
  }

  /** خط توقيع أسفل المستند: مستند مالي بيتسلّم لطرف تاني */
  function signatureBlock() {
    return '<div class="pt-sign">' +
      '<span><em>أعدّه</em><i></i></span>' +
      '<span><em>راجعه</em><i></i></span>' +
      '<span><em>استلمه</em><i></i></span>' +
    '</div>';
  }

  function buildReportDoc() {
    const list = periodExpenses();
    const total = sumMinor(list);
    $('#printDoc').innerHTML =
      tableCategories(list, total) +
      tableTypes(list, total) +
      tableMonths() +
      tablePayees(list) +
      tableInflows() +
      signatureBlock();
  }

  function buildStatementDoc(list) {
    const total = sumMinor(list);
    $('#printDoc').innerHTML =
      tableStatement(list) +
      // ملخص البنود بعد التفصيل: الطرف المستلم بيقرأ الإجمالي قبل السطور
      tableCategories(list, total) +
      signatureBlock();
  }

  $('#btnShareReport').addEventListener('click', () => {
    if (!guardHasProject()) return;
    shareText(reportSummaryText(), 'تم نسخ الملخص — الصقه في أي محادثة');
  });

  $('#btnPrintReport').addEventListener('click', () => {
    if (!guardHasProject()) return;
    if (ui.view !== 'dashboard') goto('dashboard');
    const plist = periodExpenses();
    fillPrintHeader('تقرير مصروفات', ui.period === 'all'
      ? 'التحليل يشمل كل الفترات' : 'تحليل شهر ' + monthLabel(ui.period));
    $('#printScopeTotal').textContent = intFmt.format(plist.length) + ' عملية صرف في النطاق بإجمالي ' +
      fmtMoney(sumMinor(plist));
    buildReportDoc();
    document.body.setAttribute('data-print', 'report');
    setTimeout(() => window.print(), 120);
  });

  $('#btnShareLog').addEventListener('click', () => {
    if (!guardHasProject()) return;
    shareText(logStatementText(), 'تم نسخ كشف الحساب — الصقه في أي محادثة');
  });

  $('#btnPrintLog').addEventListener('click', () => {
    if (!guardHasProject()) return;
    if (ui.view !== 'log') goto('log');
    const rows = filteredExpenses();
    fillPrintHeader('كشف حساب تفصيلي', logScopeText());
    $('#printScopeTotal').textContent = intFmt.format(rows.length) + ' عملية بإجمالي ' + fmtMoney(sumMinor(rows));
    buildStatementDoc(rows);
    document.body.setAttribute('data-print', 'log');
    setTimeout(() => window.print(), 120);
  });

  // تنظيف علامة الطباعة بعد انتهاء النافذة حتى لا تتسرّب لطباعة تانية
  window.addEventListener('afterprint', () => {
    document.body.removeAttribute('data-print');
    $('#printDoc').innerHTML = '';
  });

  // النقر على بند في التقرير ينقلك للسجل مصفّى عليه
  $('#categoryLegend').addEventListener('click', e => {
    const card = e.target.closest('[data-cat-filter]');
    if (!card) return;
    ui.filterCategory = card.dataset.catFilter;
    $('#filterCategory').value = ui.filterCategory;
    // لو التقرير على شهر محدد، ننقل نفس النطاق للسجل حتى لا تتضارب الأرقام
    renderLog();
    goto('log');
  });

  // أحداث السجل (تفويض)
  $('#expenseList').addEventListener('click', async e => {
    const edit = e.target.closest('[data-edit-expense]');
    if (edit) { openExpenseModal(edit.dataset.editExpense); return; }

    const del = e.target.closest('[data-del-expense]');
    if (!del) return;
    const id = del.dataset.delExpense;
    const item = pj().expenses.find(x => x.id === id);
    if (!item) return;
    const cat = catById(item.categoryId);

    const yes = await confirmDialog({
      title: 'حذف المصروف',
      message: fmtMoney(item.amountMinor) + ' — ' + (cat ? cat.name : '') + (item.payee ? ' — ' + item.payee : ''),
      actions: [
        { label: 'حذف', value: true, variant: 'btn-danger' },
        { label: 'إلغاء', value: null }
      ]
    });
    if (!yes) return;

    const removed = Object.assign({}, item);
    const homeId = db.activeProjectId;
    commit(d => {
      const p = d.projects.find(x => x.id === homeId);
      if (p) { p.expenses = p.expenses.filter(x => x.id !== id); p.updatedAt = Date.now(); }
    });
    deleteWithUndo('مصروف ' + fmtMoney(removed.amountMinor), d => {
      const p = d.projects.find(x => x.id === homeId);
      if (p) p.expenses.push(removed);
    });
  });

  // أحداث الدفعات
  $('#inflowList').addEventListener('click', async e => {
    const edit = e.target.closest('[data-edit-inflow]');
    if (edit) { openInflowModal(edit.dataset.editInflow); return; }

    const del = e.target.closest('[data-del-inflow]');
    if (!del) return;
    const id = del.dataset.delInflow;
    const item = pj().inflows.find(x => x.id === id);
    if (!item) return;

    // تحذير استباقي: حذف الدفعة ممكن يقلب الرصيد إلى عجز
    const t = totals();
    const after = t.inflows - item.amountMinor - t.expenses;
    const warn = after < 0 ? ' بعد الحذف هيبقى فيه عجز قدره ' + fmtMoney(Math.abs(after)) + '.' : '';

    const yes = await confirmDialog({
      title: 'حذف الدفعة',
      message: fmtMoney(item.amountMinor) + (item.source ? ' — ' + item.source : '') + '.' + warn,
      actions: [
        { label: 'حذف', value: true, variant: 'btn-danger' },
        { label: 'إلغاء', value: null }
      ]
    });
    if (!yes) return;

    const removed = Object.assign({}, item);
    const homeId = db.activeProjectId;
    commit(d => {
      const p = d.projects.find(x => x.id === homeId);
      if (p) { p.inflows = p.inflows.filter(x => x.id !== id); p.updatedAt = Date.now(); }
    });
    deleteWithUndo('دفعة ' + fmtMoney(removed.amountMinor), d => {
      const p = d.projects.find(x => x.id === homeId);
      if (p) p.inflows.push(removed);
    });
  });

  // أحداث إدارة البنود
  $('#categoryList').addEventListener('click', e => {
    const edit = e.target.closest('[data-edit-category]');
    if (edit) { openCategoryModal(edit.dataset.editCategory); return; }

    const arch = e.target.closest('[data-archive-category]');
    if (arch) {
      const id = arch.dataset.archiveCategory;
      const c = catById(id);
      if (!c) return;
      commit(d => { const x = d.categories.find(k => k.id === id); if (x) x.archived = !x.archived; });
      toast(c.archived ? 'تمت أرشفة البند' : 'تم تفعيل البند', 'success');
      return;
    }

    const del = e.target.closest('[data-del-category]');
    if (del) handleDeleteCategory(del.dataset.delCategory);
  });

  // الإعدادات
  $('#btnExportJson').addEventListener('click', exportJson);
  $('#btnShareBackup').addEventListener('click', shareBackup);
  $('#btnExportCsv').addEventListener('click', () => exportCsv('expenses'));
  $('#btnExportCsvIn').addEventListener('click', () => exportCsv('inflows'));
  $('#btnExportCsvAll').addEventListener('click', () => exportCsv('expenses', true));
  $('#btnImportJson').addEventListener('click', () => $('#fileImport').click());
  $('#btnRestoreAuto').addEventListener('click', restoreSnapshot);
  $('#btnWipe').addEventListener('click', wipeAll);

  $('#fileImport').addEventListener('change', e => {
    const file = e.target.files && e.target.files[0];
    if (file) handleImportFile(file);
    e.target.value = ''; // يسمح باختيار نفس الملف مرة أخرى
  });

  $('#encryptBackup').addEventListener('change', e => {
    const on = e.target.checked;
    if (on && !cryptoReady()) {
      e.target.checked = false;
      toast('التشفير غير متاح: افتح التطبيق عبر رابط https.', 'error', 6000);
      return;
    }
    commit(d => { d.settings.encryptBackups = on; });
    if (on) toast('النسخ الاحتياطية القادمة هتتشفّر بكلمة سر', 'success', 5000);
  });

  $('#currencyInput').addEventListener('change', e => {
    const v = e.target.value.trim().slice(0, 8) || 'ج.م';
    commit(d => { d.settings.currency = v; });
  });

  $('#companyName').addEventListener('change', e => {
    const v = e.target.value.trim().slice(0, 60);
    commit(d => { d.company.name = v; });
  });

  $('#companyPhone').addEventListener('change', e => {
    const v = e.target.value.trim().slice(0, 40);
    commit(d => { d.company.phone = v; });
  });

  $('#startOnProjects').addEventListener('change', e => {
    commit(d => { d.settings.alwaysStartOnProjects = e.target.checked; });
  });

  $('#btnPickLogo').addEventListener('click', () => $('#fileLogo').click());

  $('#fileLogo').addEventListener('change', e => {
    const file = e.target.files && e.target.files[0];
    if (file) handleLogoFile(file);
    e.target.value = '';
  });

  $('#btnRemoveLogo').addEventListener('click', () => {
    const ok = commit(d => { d.company.logo = ''; });
    if (ok) { renderLogoPreview(); toast('تم حذف الشعار', 'success'); }
  });

  /* ==========================================================
     التثبيت على الشاشة الرئيسية (أندرويد / كروم)
     ==========================================================
     كروم بيطلق beforeinstallprompt لما يستوفي التطبيق شروط التثبيت،
     فنمسك الحدث ونعرض زراً واضحاً بدل ما نطلب من المستخدم يدوّر في
     قائمة المتصفح. الحدث لا يتكرر، فلازم نحتفظ به.
  */
  let installPrompt = null;
  const isStandalone = IS_STANDALONE;

  /* ---------- مسار iOS ----------
     سفاري ما بيطلقش beforeinstallprompt ولا بيسمح بالتثبيت برمجياً إطلاقاً.
     فبدل زر مش هيشتغل، بنعرض الخطوات اليدوية + تحذير فقدان البيانات. */
  if (IS_IOS) {
    $('#btnInstall').hidden = true;
    $('#iosGuide').hidden = false;
    if (IS_STANDALONE) {
      $('#installState').textContent = 'التطبيق شغّال مثبّت على الشاشة الرئيسية. البيانات محفوظة داخله.';
      $('#iosStorageWarn').innerHTML =
        'تحذير دائم على الآيفون: <b>لو مسحت أيقونة التطبيق من الشاشة الرئيسية، بيانات المصروفات كلها بتتمسح معاها فوراً وبدون سؤال.</b> ' +
        'خُد نسخة احتياطية كل فترة واحفظها في «الملفات» أو ابعتها لنفسك.';
    } else if (!IS_SAFARI) {
      $('#installState').textContent =
        'إنت فاتح التطبيق من متصفح غير سفاري. التثبيت على آيفون بيشتغل من Safari فقط.';
    } else {
      $('#installState').textContent = 'اتبع الخطوات دي عشان تثبّت التطبيق على الشاشة الرئيسية.';
    }
  }

  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault();
    installPrompt = e;
    if (!isStandalone) {
      $('#btnInstall').hidden = false;
      $('#installState').textContent = 'التطبيق جاهز للتثبيت. اضغط الزر بالأسفل.';
    }
  });

  $('#btnInstall').addEventListener('click', async () => {
    if (!installPrompt) { $('#btnInstall').hidden = true; return; }
    installPrompt.prompt();
    let outcome = 'dismissed';
    try { outcome = (await installPrompt.userChoice).outcome; } catch (err) { /* تجاهل */ }
    installPrompt = null;
    $('#btnInstall').hidden = true;
    if (outcome === 'accepted') toast('تم تثبيت شطبلي على جهازك', 'success');
  });

  window.addEventListener('appinstalled', () => {
    installPrompt = null;
    $('#btnInstall').hidden = true;
    $('#installState').textContent = 'التطبيق مثبّت على هذا الجهاز.';
    toast('التطبيق مثبّت. افتحه من قائمة تطبيقاتك.', 'success', 5000);
  });

  /* ==========================================================
     شارة النسخة والتحديث القسري
     ==========================================================
     المشكلة التي تحلها: بعد رفع تعديل، المتصفح قد يظل يعرض النسخة
     القديمة المخزّنة دون أي إشارة. الشارة تعرض رقم الواجهة ورقم
     الكاش معاً، فإذا اختلفا تعرف فوراً أن التحديث لم يصل.
  */
  function swVersion() {
    return new Promise(resolve => {
      if (!navigator.serviceWorker || !navigator.serviceWorker.controller) return resolve(null);
      const ch = new MessageChannel();
      const timer = setTimeout(() => resolve(null), 1500);
      ch.port1.onmessage = e => { clearTimeout(timer); resolve(e.data && e.data.version); };
      try {
        navigator.serviceWorker.controller.postMessage({ type: 'GET_VERSION' }, [ch.port2]);
      } catch (err) { clearTimeout(timer); resolve(null); }
    });
  }

  async function renderVersionChip() {
    const chip = $('#versionChip');
    const sw = await swVersion();
    const swClean = sw ? String(sw).replace(/^v/, '') : null;

    if (!swClean) {
      chip.classList.remove('is-stale');
      $('#versionText').textContent = 'v' + APP_VERSION + ' • بدون كاش';
      chip.title = 'خدمة العمل بدون إنترنت غير مفعّلة على هذا العنوان.';
      return;
    }
    const stale = swClean !== APP_VERSION;
    chip.classList.toggle('is-stale', stale);
    $('#versionText').textContent = stale
      ? 'v' + APP_VERSION + ' • كاش v' + swClean
      : 'v' + APP_VERSION;
    chip.title = stale
      ? 'الكاش لسه على نسخة قديمة. اضغط للتحديث القسري.'
      : 'التطبيق على أحدث نسخة. اضغط للتحديث القسري.';
  }

  /**
   * يمسح خدمة العمل بدون إنترنت وكل الكاش ثم يعيد التحميل.
   * لا يمس localStorage إطلاقاً — بيانات المصروفات تبقى كما هي.
   */
  async function forceUpdate() {
    // بدون إنترنت سيؤدي مسح الكاش إلى صفحة فارغة لا يمكن استرجاعها
    if (navigator.onLine === false) {
      toast('التحديث القسري يحتاج إنترنت — لو مسحنا الكاش دلوقتي التطبيق مش هيفتح.', 'error', 6000);
      return;
    }
    const yes = await confirmDialog({
      title: 'تحديث قسري',
      message: 'هيتم مسح الملفات المخزّنة وإعادة تحميل التطبيق من الإنترنت. مصروفاتك ودفعاتك لن تتأثر إطلاقاً.',
      actions: [
        { label: 'حدّث الآن', value: true, variant: 'btn-primary' },
        { label: 'إلغاء', value: null }
      ]
    });
    if (!yes) return;
    try {
      if (navigator.serviceWorker) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map(r => r.unregister()));
      }
      if (self.caches) {
        const keys = await caches.keys();
        await Promise.all(keys.map(k => caches.delete(k)));
      }
    } catch (err) { /* نكمل ونعيد التحميل على أي حال */ }
    location.reload();
  }

  $('#versionChip').addEventListener('click', forceUpdate);
  $('#btnForceUpdate').addEventListener('click', forceUpdate);

  /* ==========================================================
     فحص جاهزية التثبيت
     ==========================================================
     كروم بيعمل "اختصار" بدل "تثبيت" لما شرط واحد من شروط PWA
     يفشل، ومش بيقول أي شرط. الفحص ده بيختبرهم واحداً واحداً
     ويعرض سبب الفشل والحل بدل التخمين.
  */
  async function runDiagnostics() {
    const checks = [];
    const base = location.origin + location.pathname.replace(/[^/]*$/, '');
    const ua = navigator.userAgent || '';

    /* المتصفح المدمج داخل واتساب أو فيسبوك (WebView) لا يستطيع تثبيت
       أي تطبيق مهما كانت بقية الشروط سليمة — سبب شائع جداً ولا يظهر
       للمستخدم أنه ليس كروم. */
    const inApp = /; wv\)/.test(ua) || /FBAN|FBAV|FB_IAB|Instagram|Line\/|MicroMessenger|Snapchat|Twitter/i.test(ua);
    const realChrome = /Chrome\/\d+/.test(ua) && !/EdgA|OPR\/|SamsungBrowser|Firefox|FxiOS|CriOS/i.test(ua);

    if (IS_IOS) {
      /* على iOS معايير كروم لا معنى لها. الفحص الحقيقي هنا:
         سفاري؟ مثبّت على الشاشة الرئيسية؟ */
      checks.push({
        state: IS_SAFARI ? 'pass' : 'fail',
        title: IS_SAFARI ? 'المتصفح: Safari على iOS' : 'متصفح غير سفاري على iOS',
        detail: IS_SAFARI
          ? 'التثبيت على الآيفون يدوي: زر المشاركة ← إضافة إلى الشاشة الرئيسية.'
          : 'كروم وفايرفوكس على الآيفون بيستخدموا محرك سفاري لكن من غير صلاحية التثبيت. افتح الرابط من تطبيق Safari.'
      });
      checks.push({
        state: IS_STANDALONE ? 'pass' : 'warn',
        title: IS_STANDALONE ? 'التطبيق شغّال مثبّتاً' : 'التطبيق شغّال داخل المتصفح',
        detail: IS_STANDALONE
          ? 'البيانات محفوظة في مساحة التطبيق المثبّت.'
          : 'البيانات المسجّلة هنا منفصلة عن نسخة الشاشة الرئيسية، وسفاري بيمسحها بعد ٧ أيام من عدم الاستخدام. ثبّت التطبيق وسجّل بياناتك من الأيقونة.'
      });
      checks.push({
        state: (navigator.canShare && navigator.canShare({ files: [new File(['x'], 'a.txt', { type: 'text/plain' })] })) ? 'pass' : 'warn',
        title: 'حفظ النسخة الاحتياطية',
        detail: 'سفاري بيتجاهل التنزيل المباشر، فالتطبيق بيستخدم «مشاركة» لحفظ الملف في تطبيق الملفات أو إرساله.'
      });
    } else {
      checks.push({
        state: inApp ? 'fail' : (realChrome ? 'pass' : 'warn'),
        title: inApp ? 'أنت داخل متصفح مدمج، وليس كروم'
          : (realChrome ? 'المتصفح: Google Chrome' : 'المتصفح ليس كروم أو غير معروف'),
        detail: inApp
          ? 'فتحت الرابط من داخل تطبيق آخر (واتساب أو فيسبوك مثلاً). المتصفح المدمج لا يستطيع تثبيت أي تطبيق. اضغط النقاط الثلاث ← «فتح في Chrome»، أو انسخ الرابط وافتحه من أيقونة كروم مباشرة.'
          : (realChrome ? 'مدعوم بالكامل.' : 'التثبيت التلقائي مدعوم في Chrome على أندرويد. المعرّف: ' + ua.slice(0, 110))
      });
    }

    // ١) سياق آمن: بدون https لا يعمل Service Worker إطلاقاً
    const secure = window.isSecureContext;
    checks.push({
      state: secure ? 'pass' : 'fail',
      title: secure ? 'الاتصال آمن (' + location.protocol + ')' : 'الاتصال غير آمن: ' + location.protocol,
      detail: secure
        ? 'العنوان الحالي: ' + base
        : 'التثبيت يحتاج https أو localhost. فتح الملف مباشرة من الجهاز (file://) أو عبر عنوان IP محلي لن ينجح أبداً. ارفع الملفات على GitHub Pages وافتح الرابط من هناك.'
    });

    // ٢) ملف الإعدادات
    let manifest = null;
    try {
      const res = await fetch('./manifest.json', { cache: 'no-store' });
      manifest = await res.json();
      checks.push({ state: 'pass', title: 'ملف manifest.json يُقرأ بنجاح', detail: 'الاسم: ' + (manifest.name || '—') });
    } catch (err) {
      checks.push({
        state: 'fail', title: 'تعذّر تحميل manifest.json',
        detail: 'تأكد أن الملف مرفوع بجوار index.html وأن اسمه مكتوب بالضبط manifest.json.'
      });
    }

    // ٣) الأيقونات: كروم يشترط مقاس ١٩٢ و٥١٢ بغرض any
    if (manifest) {
      const icons = manifest.icons || [];
      const has = size => icons.some(i =>
        String(i.sizes || '').split(' ').indexOf(size + 'x' + size) !== -1 &&
        String(i.purpose || 'any').indexOf('any') !== -1);
      const ok192 = has(192), ok512 = has(512);
      let reachable = true;
      try {
        const probe = await fetch('./icons/icon-192.png', { method: 'HEAD' });
        reachable = probe.ok;
      } catch (err) { reachable = false; }

      checks.push({
        state: (ok192 && ok512 && reachable) ? 'pass' : 'fail',
        title: (ok192 && ok512 && reachable) ? 'الأيقونات مكتملة (١٩٢ و٥١٢)' : 'مشكلة في الأيقونات',
        detail: !reachable
          ? 'مجلد icons غير مرفوع أو مساراته غلط. لازم يكون بجوار index.html.'
          : 'كروم يشترط أيقونة ١٩٢ وأخرى ٥١٢ بكسل بغرض any.'
      });

      const dispOk = ['standalone', 'fullscreen', 'minimal-ui'].indexOf(manifest.display) !== -1;
      checks.push({
        state: dispOk ? 'pass' : 'fail',
        title: dispOk ? 'وضع العرض: ' + manifest.display : 'وضع العرض غير صالح',
        detail: dispOk ? 'التطبيق سيفتح بدون شريط المتصفح.' : 'لازم يكون display بقيمة standalone.'
      });
    }

    // ٤) Service Worker: بدونه كروم يعرض "إضافة اختصار" فقط
    if ('serviceWorker' in navigator) {
      let reg = null;
      try { reg = await navigator.serviceWorker.getRegistration(); } catch (err) { reg = null; }
      const active = reg && (reg.active || reg.installing || reg.waiting);
      checks.push({
        state: active ? 'pass' : 'fail',
        title: active ? 'خدمة العمل بدون إنترنت مفعّلة' : 'خدمة العمل بدون إنترنت غير مسجّلة',
        detail: active
          ? 'النطاق: ' + reg.scope
          : 'أشهر سبب: فتح الرابط بدون الشرطة الأخيرة، فيبحث المتصفح عن الملف في مكان خاطئ. جرّب الرابط منتهياً بـ / — مثال: ‎https://اسمك.github.io/shatably/‎ وليس ‎/shatably‎.'
      });
    } else {
      checks.push({ state: 'fail', title: 'المتصفح لا يدعم Service Worker', detail: 'استخدم Google Chrome على أندرويد.' });
    }

    // ٥) هل التطبيق مثبّت فعلاً؟
    if (isStandalone) {
      checks.push({ state: 'pass', title: 'التطبيق يعمل الآن كتطبيق مثبّت', detail: 'أنت تستخدم النسخة المثبّتة بالفعل.' });
    } else if (installPrompt) {
      checks.push({ state: 'pass', title: 'كروم أكّد جاهزية التثبيت', detail: 'زر «تثبيت التطبيق» ظاهر بالأعلى.' });
    } else {
      checks.push({
        state: 'warn',
        title: 'كروم لم يطلق عرض التثبيت بعد',
        detail: 'لو كل ما فوق ناجح: التطبيق غالباً مثبّت بالفعل (احذف الأيقونة القديمة وأعد المحاولة)، أو المتصفح ليس Chrome، أو انتظر ثوانٍ وحدّث الصفحة.'
      });
    }
    return checks;
  }

  $('#btnDiagnose').addEventListener('click', async () => {
    const host = $('#diagList');
    host.hidden = false;
    host.innerHTML = '<li class="diag-row"><span class="diag-body">جاري الفحص…</span></li>';
    const checks = await runDiagnostics();
    const icon = s => s === 'pass' ? '#i-check' : s === 'warn' ? '#i-alert' : '#i-close';
    host.innerHTML = checks.map(c =>
      '<li class="diag-row diag-' + c.state + '">' +
        '<svg class="ic ic-sm" aria-hidden="true"><use href="' + icon(c.state) + '" xlink:href="' + icon(c.state) + '"></use></svg>' +
        '<span class="diag-body"><b>' + escapeHtml(c.title) + '</b><em>' + escapeHtml(c.detail) + '</em></span>' +
      '</li>'
    ).join('');

    // تقرير نصي جاهز للإرسال بدل وصف المشكلة بالكلام
    const mark = s => s === 'pass' ? '[ناجح]' : s === 'warn' ? '[تحذير]' : '[فاشل]';
    lastDiagReport = [
      'تقرير فحص تثبيت شطبلي',
      'نسخة الواجهة: ' + APP_VERSION,
      'نسخة الكاش: ' + ((await swVersion()) || 'غير مفعّل'),
      'العنوان: ' + location.href,
      'وضع العرض: ' + (isStandalone ? 'مثبّت' : 'متصفح'),
      ''
    ].concat(checks.map(c => mark(c.state) + ' ' + c.title + ' — ' + c.detail)).join('\n');

    $('#btnCopyDiag').hidden = false;
    buzz(15);
  });

  let lastDiagReport = '';

  $('#btnCopyDiag').addEventListener('click', async () => {
    if (!lastDiagReport) return;
    try {
      if (navigator.share) { await navigator.share({ text: lastDiagReport }); return; }
      await navigator.clipboard.writeText(lastDiagReport);
      toast('تم نسخ التقرير', 'success');
    } catch (err) {
      if (err && err.name === 'AbortError') return;
      toast('تعذّر النسخ على هذا المتصفح.', 'error');
    }
  });

  // إظهار زر المشاركة فقط لو الجهاز يدعم مشاركة الملفات
  (function detectShare() {
    try {
      const probe = new File(['{}'], 'probe.json', { type: 'application/json' });
      if (navigator.canShare && navigator.canShare({ files: [probe] })) {
        $('#btnShareBackup').hidden = false;
      }
    } catch (err) { /* المتصفح لا يدعم File أو المشاركة */ }
  })();

  /* ==========================================================
     التشغيل الأولي
     ========================================================== */
  applyTheme();
  renderAll();
  bootRoute();
  renderVersionChip();

  /**
   * أول شاشة تقابل المستخدم.
   * قرار تصميمي: شاشة المشاريع مش شرطاً في كل مرة. لو عندك مشروع
   * واحد شغّال، إجبارك على ضغطة زيادة كل صباح مضايقة بلا فايدة.
   * فالقاعدة: تظهر لو مفيش مشروع مفتوح، أو عندك أكتر من مشروع شغّال،
   * أو فعّلت الخيار من الإعدادات. وفي كل الأحوال المبدّل ثابت في
   * الترويسة، والرابط (#/projects) بيفتحها مباشرة.
   */
  function bootRoute() {
    const hash = (location.hash || '').replace('#/', '');
    if (VIEWS.indexOf(hash) !== -1) { syncViewFromHash(); return; }

    const activeCount = db.projects.filter(p => p.status === 'active').length;
    const start = (!hasProject() || activeCount > 1 || db.settings.alwaysStartOnProjects)
      ? 'projects' : 'dashboard';
    goto(start, { replace: true });
  }

  /* فحص تلقائي عند التشغيل: لو فيه سبب يمنع التثبيت، يظهر على
     الشاشة الرئيسية مباشرة بدل انتظار المستخدم يفتح الإعدادات. */
  $('#blockerClose').addEventListener('click', () => { $('#installBlocker').hidden = true; });
  setTimeout(async () => {
    if (isStandalone) return; // مثبّت بالفعل، لا داعي للتنبيه
    try {
      const checks = await runDiagnostics();
      const bad = checks.find(c => c.state === 'fail');
      if (!bad) return;
      $('#blockerTitle').textContent = 'التثبيت غير متاح: ' + bad.title;
      $('#blockerDetail').textContent = bad.detail;
      $('#installBlocker').hidden = false;
    } catch (err) { /* الفحص إضافة مساعدة فقط */ }
  }, 1800);

  if (navigator.serviceWorker) {
    // بعد سيطرة الخدمة على الصفحة يصبح رقم الكاش متاحاً
    navigator.serviceWorker.ready.then(() => setTimeout(renderVersionChip, 400)).catch(() => {});
  }

  /* اختصار "تسجيل مصروف" من أيقونة التطبيق على الشاشة الرئيسية.
     مع تعدد المشاريع الاختصار بيسجّل في المشروع المفتوح آخر مرة —
     فبنعرض اسمه في تنبيه سريع بدل ما المستخدم يكتشف بعد الحفظ
     إنه سجّل المصروف في المشروع الغلط. */
  if (new URLSearchParams(location.search).get('action') === 'add') {
    history.replaceState(history.state, '', location.pathname + location.hash);
    setTimeout(() => {
      if (!hasProject()) { goto('projects'); toast('اختر المشروع الأول قبل تسجيل المصروف.', 'error', 4500); return; }
      if (isLocked()) { goto('projects'); toast('آخر مشروع مفتوح مؤرشف. اختر مشروعاً شغّالاً.', 'error', 5000); return; }
      toast('تسجيل مصروف في «' + pj().name + '»', 'info', 3200);
      openExpenseModal();
    }, 250);
  }

  // تذكير بالنسخ الاحتياطي: أهم حماية في تطبيق بياناته محلية بالكامل
  (function backupNag() {
    const last = db.meta.lastBackupAt;
    const days = last ? (Date.now() - last) / 86400000 : Infinity;
    const totalRows = db.projects.reduce((a, p) => a + p.expenses.length, 0);
    if (totalRows >= 5 && days >= BACKUP_STALE_DAYS) {
      setTimeout(() => {
        toast('مر وقت طويل على آخر نسخة احتياطية.', 'error', 9000, {
          label: 'احفظها الآن',
          onClick: shareBackup
        });
      }, 2200);
    }
  })();

  // طلب تخزين دائم: يقلّل احتمال حذف المتصفح للبيانات تلقائياً
  if (navigator.storage && navigator.storage.persist) {
    navigator.storage.persisted().then(p => { if (!p) navigator.storage.persist(); }).catch(() => {});
  }

  /* ---------- استرجاع من المرآة عند فقدان التخزين ----------
     السيناريو الحقيقي على iOS: المستخدم فتح التطبيق بعد أسبوعين
     فلاقى كل حاجة اتمسحت. لو المرآة لسه موجودة، بنعرض عليه استرجاعها
     بدل ما يفتكر إن البيانات ضاعت للأبد. لا نسترجع تلقائياً أبداً:
     الكتابة فوق بيانات موجودة بدون إذن أخطر من عرض التطبيق فاضي. */
  if (bootedEmpty) {
    idbGet(DB_KEY).then(async saved => {
      if (!saved || !saved.data) return;
      const rows = (saved.data.projects || []).reduce(
        (a, p) => a + (p.expenses || []).length + (p.inflows || []).length, 0);
      if (!rows) return;
      const when = new Date(saved.at || Date.now());
      const yes = await confirmDialog({
        title: 'لقينا نسخة من بياناتك',
        message: 'التخزين الأساسي للتطبيق فاضي، بس فيه نسخة محفوظة داخلياً فيها ' + rows +
                 ' سجل، آخر تحديث ليها ' + when.toLocaleDateString('ar-EG') +
                 '. تحب نسترجعها؟ (ده بيحصل لما المتصفح يمسح بيانات المواقع لعدم الاستخدام)',
        actions: [
          { label: 'استرجع البيانات', value: true, variant: 'btn-primary' },
          { label: 'ابدأ فاضي', value: null }
        ]
      });
      if (!yes) return;
      db = reconcile(saved.data);
      persist(db);
      renderAll(); applyTheme(); syncViewFromHash();
      toast('تم استرجاع بياناتك.', 'success', 6000);
    }).catch(() => { /* مفيش مرآة: مستخدم جديد فعلاً */ });
  }

  /* ---------- لافتة التثبيت على iOS ----------
     الخطر اللي بتغطيه: على iOS التخزين داخل تبويب سفاري بيتمسح بعد
     ٧ أيام من عدم الاستخدام، وبيبقى منفصل تماماً عن نسخة الشاشة
     الرئيسية. مستخدم بيسجّل مصروفاته في تبويب سفاري = بيانات هتضيع. */
  if (IS_IOS && !IS_STANDALONE) {
    const main = document.getElementById('main') || document.body;
    const bar = document.createElement('div');
    bar.className = 'ios-banner';
    bar.setAttribute('role', 'status');
    bar.innerHTML =
      '<span>إنت فاتح التطبيق داخل المتصفح. ثبّته على الشاشة الرئيسية من زر المشاركة ' +
      '← «إضافة إلى الشاشة الرئيسية» — سفاري بيمسح بيانات المواقع بعد ٧ أيام من عدم الفتح.</span>';
    const x = document.createElement('button');
    x.type = 'button';
    x.setAttribute('aria-label', 'إخفاء التنبيه');
    x.textContent = '×';
    x.addEventListener('click', () => bar.remove());
    bar.appendChild(x);
    main.insertBefore(bar, main.firstChild);
  }

  /* ==========================================================
     تسجيل الـ Service Worker (مسار نسبي ليعمل على GitHub Pages)
     ========================================================== */
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').then(reg => {
        reg.addEventListener('updatefound', () => {
          const nw = reg.installing;
          if (!nw) return;
          nw.addEventListener('statechange', () => {
            if (nw.state === 'installed' && navigator.serviceWorker.controller) {
              const banner = $('#updateBanner');
              banner.hidden = false;
              $('#btnReload').onclick = () => {
                nw.postMessage({ type: 'SKIP_WAITING' });
              };
            }
          });
        });
      }).catch(() => { /* التطبيق يعمل عادي حتى لو فشل التسجيل */ });

      let reloading = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (reloading) return;
        reloading = true;
        location.reload();
      });
    });
  }
})();
