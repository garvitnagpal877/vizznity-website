(function () {
  'use strict';

  /* ============ ENQUIRY FORM BACKEND INTEGRATION ============ */
  const SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbylawr69eUjp2nHKyLXKUADSymFfOExcwl1jeKuAC2QmuhnNSuYJ3izhHDcGcF5KAiJ/exec';
  const PAGE_LOADED_AT = Date.now();
  const POLICY_VERSION = '2026-10-30-v1.1';
  const SUBMIT_TIMEOUT_MS = 30000;
  let pendingSubmit = null; /* {id, sig}: kept in memory only; reused on retry so the server can de-duplicate */
  let isSubmitting = false;

  function isValidEmail(v) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) && v.length <= 254;
  }

  function newRequestId() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 12);
  }

  /* Resolves with parsed JSON reply from Apps Script; throws on timeout, network, HTTP or parse failure. */
  async function postEnquiry(payload) {
    const ctrl = new AbortController();
    const timer = setTimeout(function () { ctrl.abort(); }, SUBMIT_TIMEOUT_MS);
    try {
      const res = await fetch(SCRIPT_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(payload),
        redirect: 'follow',
        credentials: 'omit',
        signal: ctrl.signal
      });
      if (!res.ok) throw new Error('http_' + res.status);
      const raw = await res.text();
      try {
        return JSON.parse(raw);
      } catch (_) {
        throw new Error('invalid_json');
      }
    } finally {
      clearTimeout(timer);
    }
  }

  const enquiryForm = document.getElementById('enquiryForm');
  if (enquiryForm) {
    enquiryForm.addEventListener('submit', async function (e) {
      e.preventDefault();
      if (isSubmitting) return;
      const f = e.target;
      const v = function (id) { return document.getElementById(id).value.trim(); };
      const name = v('enqName');
      const email = v('enqEmail');
      const company = v('enqCompany');
      const phone = v('enqPhone');
      const category = v('enqCategory');
      const message = v('enqMessage');
      const consent = document.getElementById('enqConsent').checked;
      const honeypot = document.getElementById('enqWebsite').value;
      const submitBtn = document.getElementById('enqSubmitBtn');
      const statusEl = document.getElementById('enqStatus');
      const show = function (text, cls) {
        statusEl.textContent = text;
        statusEl.className = 'form-status' + (cls ? ' ' + cls : '');
      };

      if (!name) { document.getElementById('enqName').focus(); return show('Please enter your full name.', 'error'); }
      if (!isValidEmail(email)) { document.getElementById('enqEmail').focus(); return show('Please enter a valid email address.', 'error'); }
      if (phone && !/^[0-9+()\-\s]{7,20}$/.test(phone)) { document.getElementById('enqPhone').focus(); return show('Please enter a valid contact number or leave it blank.', 'error'); }
      if (!category) { document.getElementById('enqCategory').focus(); return show('Please select an enquiry category.', 'error'); }
      if (!message) { document.getElementById('enqMessage').focus(); return show('Please describe your enquiry.', 'error'); }
      if (!consent) { document.getElementById('enqConsent').focus(); return show('Please accept the privacy acknowledgement to continue.', 'error'); }

      const sig = JSON.stringify([name, email, company, phone, category, message]);
      if (!pendingSubmit || pendingSubmit.sig !== sig) {
        pendingSubmit = { id: newRequestId(), sig: sig };
      }

      isSubmitting = true;
      submitBtn.disabled = true;
      submitBtn.textContent = 'Sending...';
      show('', '');
      try {
        const r = await postEnquiry({
          formType: 'enquiry',
          requestId: pendingSubmit.id,
          name: name,
          email: email,
          company: company,
          phone: phone,
          category: category,
          message: message,
          consent: true,
          policyVersion: POLICY_VERSION,
          website: honeypot,
          elapsedMs: Date.now() - PAGE_LOADED_AT
        });
        if (r && r.ok && r.recorded) {
          let t = 'Thank you. Your enquiry has been received' + (r.enquiryId ? ' (Reference: ' + r.enquiryId + ')' : '') + '.';
          t += (r.ack === 'failed')
            ? ' We could not send the confirmation email, but we will respond to you by email.'
            : ' A confirmation has been emailed to you.';
          show(t, 'success');
          f.reset();
          pendingSubmit = null;
        } else if (r && (r.error === 'validation' || r.error === 'rate' || r.error === 'form_closed')) {
          show(r.message || 'Please check your details and try again.', 'error');
          pendingSubmit = null;
        } else if (r && r.error === 'server') {
          show((r.message || 'Server error.') + ' You can press Send Enquiry again to retry safely.', 'error');
        } else {
          throw new Error('not_recorded');
        }
      } catch (err) {
        show('We could not confirm that your enquiry was received. Please press Send Enquiry again (it will not be duplicated) or email info@vizznity.com.', 'error');
      } finally {
        isSubmitting = false;
        submitBtn.disabled = false;
        submitBtn.textContent = 'Send Enquiry';
      }
    });
  }

  /* ============ HERO WORKBENCH MODE & FILTER ============ */
  const wbModeBtns = document.querySelectorAll('.wb-mode-btn[data-mode]');
  const wbAfter = document.getElementById('wbAfter');
  const wbBefore = document.getElementById('wbBefore');
  wbModeBtns.forEach(function (btn) {
    btn.addEventListener('click', function () {
      const mode = btn.getAttribute('data-mode');
      wbModeBtns.forEach(function (b) { b.setAttribute('aria-pressed', b === btn ? 'true' : 'false'); });
      if (wbAfter) wbAfter.hidden = mode !== 'after';
      if (wbBefore) wbBefore.hidden = mode !== 'before';
    });
  });

  const wsTabs = document.querySelectorAll('.ws-tab[data-filter]');
  const wsRows = document.querySelectorAll('#wsTableBody tr');
  wsTabs.forEach(function (tab) {
    tab.addEventListener('click', function () {
      const filter = tab.getAttribute('data-filter');
      wsTabs.forEach(function (t) { t.setAttribute('aria-pressed', t === tab ? 'true' : 'false'); });
      wsRows.forEach(function (row) {
        const state = row.getAttribute('data-state');
        row.hidden = filter !== 'all' && state !== filter;
      });
    });
  });

  /* ============ LIVE TOOLSHUB CATALOG SHOWCASE ============ */
  const TOOL_PREVIEWS = {
    'excel-merger': {
      title: 'Excel Sheet Merger',
      meta: 'Excel Utilities',
      summary: 'Combine two sheets from one workbook using exact, partial or fuzzy matching on one or more key columns, with inner, left, right or full outer join.',
      input: 'One workbook (.xlsx, .xlsm, .xls or .csv) containing both sheets',
      output: 'merged_output.xlsx with a Merged sheet and match statistics',
      toolUrl: 'https://tools.vizznity.com/tools/excel-merger.html',
      guideUrl: 'https://tools.vizznity.com/docs/excel-merger-guide.html'
    },
    'msme-interest': {
      title: 'MSME Interest Calculator',
      meta: 'Audit & Compliance',
      summary: 'Compute delayed-payment interest under the MSMED Act with monthly compounding and period-wise RBI Bank Rate tracking.',
      input: 'Invoice list with invoice no., vendor, amount, GRN date, terms and payment date',
      output: 'MSME_Working.xlsx with period-by-period compounding and totals',
      toolUrl: 'https://tools.vizznity.com/tools/msme-interest-calculator.html',
      guideUrl: 'https://tools.vizznity.com/docs/msme-interest-calculator-guide.html'
    },
    'ageing-analysis': {
      title: 'Ageing Analysis Tool',
      meta: 'Audit & Compliance',
      summary: 'Build receivables, payables or inventory ageing working papers with custom day buckets, grace periods and bucket-level aggregation rules.',
      input: 'Workbook with start/end dates or a single date column',
      output: 'Ageing_Analysis.xlsx with row-level buckets and Ageing Summary sheet',
      toolUrl: 'https://tools.vizznity.com/tools/ageing-analysis-tool.html',
      guideUrl: 'https://tools.vizznity.com/docs/ageing-analysis-guide.html'
    },
    'po-splitting': {
      title: 'PO Splitting Detection Tool',
      meta: 'Procurement',
      summary: 'Scan a purchase order register for same-supplier orders clustered within a rolling date window that exceed approval matrix thresholds.',
      input: 'PO dump with PO no., date, supplier and value, plus approval matrix',
      output: 'po_splitting_cases.xlsx with Cases, Daily Summary and Matrix sheets',
      toolUrl: 'https://tools.vizznity.com/tools/po-splitting-detector.html',
      guideUrl: 'https://tools.vizznity.com/docs/po-splitting-detector-guide.html'
    },
    'purchase-rate': {
      title: 'Purchase Rate Comparison & Audit Annexure',
      meta: 'Procurement',
      summary: 'Flag items procured from multiple suppliers in the same month above the lowest rate, quantify excess cost and build a ready-to-file audit annexure.',
      input: 'PO register with PO no., date, supplier, item code, price and quantity',
      output: 'Working, Annexure, or complete audit workbook',
      toolUrl: 'https://tools.vizznity.com/tools/purchase-rate-comparison-annexure-tool.html',
      guideUrl: 'https://tools.vizznity.com/docs/purchase-rate-comparison-guide.html'
    },
    'combine-sheets': {
      title: 'Combine Excel Sheets Tool',
      meta: 'Excel Utilities',
      summary: 'Select a folder or set of workbooks and combine selected worksheets into separate tabs or stacked into a single sheet.',
      input: 'Folder or set of .xlsx, .xls, .xlsm or .xlsb workbooks',
      output: 'Combined_Workbook.xlsx or Merged_Single_Sheet.xlsx',
      toolUrl: 'https://tools.vizznity.com/tools/combine-excel-sheets-tool.html',
      guideUrl: 'https://tools.vizznity.com/docs/combine-excel-sheets-guide.html'
    }
  };

  const toolBtns = document.querySelectorAll('.tool-tab-btn[data-tool]');
  const toolTitle = document.getElementById('toolPreviewTitle');
  const toolMeta = document.getElementById('toolPreviewMeta');
  const toolSummary = document.getElementById('toolPreviewSummary');
  const toolInput = document.getElementById('toolPreviewInput');
  const toolOutput = document.getElementById('toolPreviewOutput');
  const toolLaunch = document.getElementById('toolLaunchLink');
  const toolGuide = document.getElementById('toolGuideLink');

  toolBtns.forEach(function (btn) {
    btn.addEventListener('click', function () {
      const key = btn.getAttribute('data-tool');
      const data = TOOL_PREVIEWS[key];
      if (!data) return;
      toolBtns.forEach(function (b) { b.setAttribute('aria-pressed', b === btn ? 'true' : 'false'); });
      if (toolTitle) toolTitle.textContent = data.title;
      if (toolMeta) toolMeta.textContent = data.meta;
      if (toolSummary) toolSummary.textContent = data.summary;
      if (toolInput) toolInput.textContent = data.input;
      if (toolOutput) toolOutput.textContent = data.output;
      if (toolLaunch) toolLaunch.href = data.toolUrl;
      if (toolGuide) toolGuide.href = data.guideUrl;
    });
  });

  /* ============ MOBILE NAV TOGGLE LOGIC ============ */
  const navToggle = document.getElementById('navToggle');
  const mainNav = document.getElementById('mainNav');

  function closeMobileNav(returnFocus) {
    if (!mainNav || !navToggle) return;
    mainNav.classList.remove('open');
    navToggle.classList.remove('active');
    navToggle.setAttribute('aria-expanded', 'false');
    if (returnFocus) navToggle.focus();
  }

  if (navToggle && mainNav) {
    navToggle.addEventListener('click', function () {
      const isOpen = mainNav.classList.toggle('open');
      navToggle.classList.toggle('active', isOpen);
      navToggle.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
    });

    mainNav.querySelectorAll('a').forEach(function (link) {
      link.addEventListener('click', function () {
        closeMobileNav(false);
      });
    });

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && mainNav.classList.contains('open')) {
        closeMobileNav(true);
      }
    });

    window.addEventListener('resize', function () {
      if (window.innerWidth > 900 && mainNav.classList.contains('open')) {
        closeMobileNav(false);
      }
    });
  }

  /* ============ ACTIVE NAV HIGHLIGHT (scrollspy) ============ */
  const siteMain = document.getElementById('siteMain');
  const navLinks = mainNav ? Array.from(mainNav.querySelectorAll('a[href^="#"]')) : [];
  const spySections = navLinks
    .map(function (link) { return document.querySelector(link.getAttribute('href')); })
    .filter(Boolean);

  function setActiveLink(id) {
    navLinks.forEach(function (link) {
      link.classList.toggle('active', link.getAttribute('href') === '#' + id);
    });
  }

  let spyTicking = false;
  function updateActiveNav() {
    if (!siteMain || siteMain.hidden) return;
    if (window.scrollY < 120) { setActiveLink('home'); return; }
    const marker = window.scrollY + 140;
    let current = spySections[0] ? spySections[0].id : 'home';
    spySections.forEach(function (sec) {
      if (sec.offsetTop <= marker) current = sec.id;
    });
    if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 24 && spySections.length) {
      current = spySections[spySections.length - 1].id;
    }
    setActiveLink(current);
  }

  window.addEventListener('scroll', function () {
    if (!spyTicking) {
      spyTicking = true;
      requestAnimationFrame(function () { updateActiveNav(); spyTicking = false; });
    }
  }, { passive: true });
  window.addEventListener('resize', updateActiveNav);

  /* ============ PROGRESSIVE SCROLL REVEAL ============ */
  const revealItems = Array.from(document.querySelectorAll('.reveal'));
  const prefersReducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if ('IntersectionObserver' in window && !prefersReducedMotion && revealItems.length) {
    try {
      const vh = window.innerHeight || document.documentElement.clientHeight || 800;
      revealItems.forEach(function (el) {
        if (el.getBoundingClientRect().top < vh * 0.95) el.classList.add('in');
      });
      document.documentElement.classList.add('has-reveal');
      const revealObserver = new IntersectionObserver(function (entries, obs) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            entry.target.classList.add('in');
            obs.unobserve(entry.target);
          }
        });
      }, { threshold: 0.05, rootMargin: '0px 0px -20px 0px' });
      revealItems.forEach(function (el) {
        if (!el.classList.contains('in')) revealObserver.observe(el);
      });
      /* Failsafe: ensure no section remains hidden if scrolled rapidly or observer skips */
      window.addEventListener('scroll', function () {
        const h = window.innerHeight || 800;
        revealItems.forEach(function (el) {
          if (!el.classList.contains('in') && el.getBoundingClientRect().top < h * 1.05) {
            el.classList.add('in');
            revealObserver.unobserve(el);
          }
        });
      }, { passive: true });
    } catch (_) {
      document.documentElement.classList.remove('has-reveal');
      revealItems.forEach(function (el) { el.classList.add('in'); });
    }
  } else {
    revealItems.forEach(function (el) { el.classList.add('in'); });
  }

  /* ============ LEGAL PAGE ROUTER (hash based, single-file site) ============ */
  const LEGAL_TITLES = {
    'legal-identity': 'Legal Identity Disclosure',
    'privacy-policy': 'Privacy Policy',
    'terms-and-conditions': 'Terms & Conditions',
    'disclaimer': 'Disclaimer',
    'intellectual-property': 'Intellectual Property Policy',
    'cookie-notice': 'Cookie & Tracking Notice',
    'grievance': 'Grievance / Contact Information'
  };
  const DEFAULT_TITLE = document.title;

  function routeFromHash(isInitial) {
    const id = decodeURIComponent(location.hash.replace(/^#/, ''));
    const isLegal = Object.prototype.hasOwnProperty.call(LEGAL_TITLES, id);

    document.querySelectorAll('.legal-page').forEach(function (p) {
      p.classList.toggle('active', isLegal && p.id === id);
    });
    if (siteMain) siteMain.hidden = isLegal;

    if (isLegal) {
      document.title = LEGAL_TITLES[id] + ' - Vizznity';
      window.scrollTo({ top: 0, behavior: 'instant' });
      navLinks.forEach(function (a) { a.classList.remove('active'); });
    } else {
      document.title = DEFAULT_TITLE;
      const target = id ? document.getElementById(id) : null;
      if (target) {
        target.scrollIntoView({ behavior: isInitial ? 'instant' : 'smooth' });
      } else if (!isInitial) {
        window.scrollTo({ top: 0, behavior: 'instant' });
      }
      requestAnimationFrame(updateActiveNav);
    }
  }

  window.addEventListener('hashchange', function () { routeFromHash(false); });
  routeFromHash(true);
})();
