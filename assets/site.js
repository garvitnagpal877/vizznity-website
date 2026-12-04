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

  /* ============ SOFTWARE BY VIZZNITY CATALOGUE ============ */
  /*
   * Maintainable product configuration.
   * To launch a paid product, add a paid edition, or move a product from Coming Soon to Free/Paid,
   * update the product entry below instead of rewriting HTML.
   *
   * availability: 'free' | 'paid' | 'free-paid' | 'coming-soon'
   * pricingModel: 'free' | 'one-time' | 'subscription' | 'freemium' | 'custom-quote' | 'tbd'
   * price: confirmed display string (e.g. 'INR 1,499') or null (never display unconfirmed prices)
   */
  const SOFTWARE_CATALOG = [
    {
      id: 'vizznity-todo',
      name: 'To-Do by Vizznity',
      icon: 'desktop',
      productType: 'Windows Desktop Application',
      category: 'Desktop Applications',
      operatingSystem: 'Windows',
      description: 'A desktop productivity application for managing work and personal tasks, deadlines, and reminders.',
      availability: 'free',
      pricingModel: 'free',
      price: null,
      freeEdition: null,
      paidEdition: null,
      productUrl: null,
      downloadUrl: 'https://github.com/garvitnagpal877/vizznity-website/releases/download/v1.1.0/To-Do-by-Vizznity-Setup.exe',
      downloadFilename: 'To-Do-by-Vizznity-Setup.exe',
      fileType: '.exe',
      demoUrl: null,
      documentationUrl: 'to-do-guide.html',
      documentationLabel: 'How to Use',
      requirements: 'Windows',
      version: '1.1.0',
      ctaLabel: 'Download for Windows',
      enquiryCategory: 'Product information',
      enquiryNote: 'Enquiry regarding To-Do by Vizznity for Windows.',
      featured: true
    },
    {
      id: 'custom-business-software',
      name: 'Custom Business & Workflow Software',
      icon: 'custom',
      productType: 'Tailored Business Application',
      category: 'Business & Productivity',
      operatingSystem: null,
      description: 'Purpose-built business software tailored around your spreadsheets, approval rules, inventory registers, and reporting requirements.',
      availability: 'paid',
      pricingModel: 'custom-quote',
      price: null,
      freeEdition: null,
      paidEdition: null,
      productUrl: null,
      downloadUrl: null,
      downloadFilename: null,
      fileType: null,
      demoUrl: null,
      documentationUrl: null,
      requirements: null,
      version: null,
      ctaLabel: 'Talk to Us',
      enquiryCategory: 'Commercial proposal',
      enquiryNote: 'I would like to discuss custom business and workflow software requirements with Vizznity.',
      featured: true
    }
  ];

  const SW_ICON_PATHS = {
    suite: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
    finance: '<path d="M3 3v18h18"/><path d="M18 17V9"/><path d="M13 17V5"/><path d="M8 17v-3"/>',
    audit: '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="m9 12 2 2 4-4"/>',
    excel: '<path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"/><polyline points="14 2 14 8 20 8"/><path d="M8 13h8"/><path d="M8 17h8"/>',
    desktop: '<rect width="20" height="14" x="2" y="3" rx="2"/><line x1="8" x2="16" y1="21" y2="21"/><line x1="12" x2="12" y1="17" y2="21"/>',
    custom: '<polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/>'
  };

  function isSafeUrl(url) {
    if (typeof url !== 'string') return false;
    const trimmed = url.trim();
    if (!trimmed) return false;
    if (trimmed.startsWith('#')) return true;
    if (/^https?:\/\//i.test(trimmed)) return true;
    if (trimmed.startsWith('//') || /^[a-z][a-z0-9+.-]*:/i.test(trimmed)) return false;
    return true;
  }

  function isExternalUrl(url) {
    return typeof url === 'string' && /^https?:\/\//i.test(url.trim());
  }

  function getDownloadCtaLabel(product) {
    if (product && product.ctaLabel) return product.ctaLabel;
    if (product && product.operatingSystem && /windows/i.test(product.operatingSystem)) {
      return 'Download for Windows';
    }
    return 'Get Free Software';
  }

  function getSpecsText(product) {
    const parts = [];
    if (product.operatingSystem) {
      parts.push('OS: ' + product.operatingSystem);
    } else if (product.requirements) {
      parts.push(product.requirements);
    }
    if (product.fileType && product.availability !== 'coming-soon') {
      parts.push(product.fileType + ' installer');
    }
    if (product.version) {
      parts.push('v' + product.version);
    }
    if (product.requirements && product.operatingSystem && product.requirements !== product.operatingSystem) {
      parts.push(product.requirements);
    }
    return parts.join(' · ');
  }

  function attachDownloadGuard(linkEl, product, feedbackParent) {
    if (!linkEl || isExternalUrl(linkEl.getAttribute('href')) || (linkEl.getAttribute('href') || '').startsWith('#')) return;
    linkEl.addEventListener('click', async function (e) {
      if (!location.protocol.startsWith('http')) return;
      e.preventDefault();
      const href = linkEl.getAttribute('href');
      const existingNotice = feedbackParent ? feedbackParent.querySelector('.sw-download-notice') : null;
      if (existingNotice) existingNotice.remove();
      try {
        const res = await fetch(href, { method: 'HEAD', cache: 'no-store' });
        if (!res.ok) throw new Error('missing');
        const tmp = document.createElement('a');
        tmp.href = href;
        tmp.setAttribute('download', product.downloadFilename || '');
        tmp.style.display = 'none';
        document.body.appendChild(tmp);
        tmp.click();
        tmp.remove();
      } catch (_) {
        if (feedbackParent) {
          const notice = document.createElement('div');
          notice.className = 'sw-download-notice';
          notice.setAttribute('role', 'status');
          notice.textContent = 'The installer for ' + product.name + ' is currently unavailable. Please use the enquiry form below if you need assistance.';
          feedbackParent.appendChild(notice);
        }
      }
    });
  }

  function getStatusMeta(availability) {
    switch (availability) {
      case 'free':
        return { label: 'FREE', badgeClass: 'sw-status--free', defaultCta: 'Get Free Software' };
      case 'paid':
        return { label: 'PAID SOFTWARE', badgeClass: 'sw-status--paid', defaultCta: 'View Pricing' };
      case 'free-paid':
        return {
          label: 'FREE + PRO',
          badgeClass: 'sw-status--free-paid',
          defaultCta: 'Explore Editions',
          editionNote: 'Start with the free edition. Upgrade when you need additional features.'
        };
      case 'coming-soon':
      default:
        return { label: 'COMING SOON', badgeClass: 'sw-status--soon', defaultCta: 'Notify Me' };
    }
  }

  function createSvgIcon(iconKey) {
    const svgNS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('width', '18');
    svg.setAttribute('height', '18');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.5');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.innerHTML = SW_ICON_PATHS[iconKey] || SW_ICON_PATHS.custom;
    return svg;
  }

  function prefillEnquiry(category, note) {
    const catSelect = document.getElementById('enqCategory');
    const msgBox = document.getElementById('enqMessage');
    if (catSelect && category) {
      const match = Array.from(catSelect.options).find(function (opt) { return opt.value === category || opt.text === category; });
      if (match) catSelect.value = match.value;
    }
    if (msgBox && note && (!msgBox.value.trim() || msgBox.dataset.autofilled === 'true')) {
      msgBox.value = note;
      msgBox.dataset.autofilled = 'true';
    }
    const target = document.getElementById('enquiry-form');
    if (target) target.scrollIntoView({ behavior: 'smooth' });
    const nameInput = document.getElementById('enqName');
    if (nameInput) {
      setTimeout(function () { nameInput.focus({ preventScroll: true }); }, 250);
    }
  }

  const enqMsgEl = document.getElementById('enqMessage');
  if (enqMsgEl) {
    enqMsgEl.addEventListener('input', function () {
      enqMsgEl.dataset.autofilled = 'false';
    });
  }

  document.querySelectorAll('[data-enquiry-category]').forEach(function (el) {
    el.addEventListener('click', function (e) {
      e.preventDefault();
      prefillEnquiry(el.getAttribute('data-enquiry-category'), el.getAttribute('data-enquiry-note'));
    });
  });

  /* Software Detail / Editions Modal */
  const swModal = document.getElementById('softwareModal');
  const swModalClose = document.getElementById('swModalClose');
  const swModalStatus = document.getElementById('swModalStatus');
  const swModalMeta = document.getElementById('swModalMeta');
  const swModalTitle = document.getElementById('swModalTitle');
  const swModalDesc = document.getElementById('swModalDesc');
  const swModalEditionNote = document.getElementById('swModalEditionNote');
  const swModalSpecs = document.getElementById('swModalSpecs');
  const swModalEditions = document.getElementById('swModalEditions');
  const swModalActions = document.getElementById('swModalActions');
  let swModalTrigger = null;

  function closeSoftwareModal() {
    if (!swModal || swModal.hidden) return;
    swModal.hidden = true;
    document.body.style.overflow = '';
    if (swModalTrigger && typeof swModalTrigger.focus === 'function') {
      swModalTrigger.focus();
      swModalTrigger = null;
    }
  }

  function appendActionLink(container, label, href, cls, ariaLabel, isDownload, downloadFilename) {
    const a = document.createElement('a');
    a.className = cls;
    a.href = href;
    if (ariaLabel) a.setAttribute('aria-label', ariaLabel);
    a.textContent = label;
    if (isExternalUrl(href)) {
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      const sr = document.createElement('span');
      sr.className = 'sr-only';
      sr.textContent = ' (opens in a new tab)';
      a.appendChild(sr);
    }
    if (isDownload) a.setAttribute('download', downloadFilename || '');
    container.appendChild(a);
    return a;
  }

  function renderEditionBox(title, editionData, isPro) {
    const box = document.createElement('div');
    box.className = 'sw-edition-box' + (isPro ? ' sw-edition-box--pro' : '');
    const heading = document.createElement('div');
    heading.className = 'sw-edition-head';
    const nameEl = document.createElement('span');
    nameEl.className = 'sw-edition-name';
    nameEl.textContent = (editionData && editionData.label) || title;
    heading.appendChild(nameEl);
    if (editionData && editionData.price) {
      const priceEl = document.createElement('span');
      priceEl.className = 'sw-edition-price';
      priceEl.textContent = editionData.price;
      heading.appendChild(priceEl);
    }
    box.appendChild(heading);
    if (editionData && editionData.summary) {
      const sum = document.createElement('p');
      sum.className = 'sw-edition-sum';
      sum.textContent = editionData.summary;
      box.appendChild(sum);
    }
    if (editionData && Array.isArray(editionData.features) && editionData.features.length) {
      const ul = document.createElement('ul');
      ul.className = 'sw-edition-list';
      editionData.features.forEach(function (feat) {
        const li = document.createElement('li');
        li.textContent = feat;
        ul.appendChild(li);
      });
      box.appendChild(ul);
    }
    return box;
  }

  function openSoftwareModal(product, triggerEl) {
    if (!swModal || !product) return;
    swModalTrigger = triggerEl || document.activeElement;
    const meta = getStatusMeta(product.availability);

    if (swModalStatus) {
      swModalStatus.className = 'sw-status ' + meta.badgeClass;
      swModalStatus.textContent = meta.label;
    }
    if (swModalMeta) {
      swModalMeta.textContent = [product.category, product.productType].filter(Boolean).join(' · ');
    }
    if (swModalTitle) swModalTitle.textContent = product.name;
    if (swModalDesc) swModalDesc.textContent = product.description;
    if (swModalEditionNote) {
      swModalEditionNote.hidden = product.availability !== 'free-paid';
    }

    if (swModalSpecs) {
      swModalSpecs.innerHTML = '';
      const specItems = [];
      if (product.operatingSystem) specItems.push('OS: ' + product.operatingSystem);
      if (product.fileType && product.availability !== 'coming-soon') specItems.push('Installer: ' + product.fileType);
      if (product.version) specItems.push('Version: ' + product.version);
      if (product.requirements && product.requirements !== product.operatingSystem) specItems.push('Requirements: ' + product.requirements);
      if (product.price && product.availability !== 'coming-soon') specItems.push('Price: ' + product.price);
      if (specItems.length) {
        specItems.forEach(function (txt) {
          const span = document.createElement('span');
          span.textContent = txt;
          swModalSpecs.appendChild(span);
        });
        swModalSpecs.hidden = false;
      } else {
        swModalSpecs.hidden = true;
      }
    }

    if (swModalEditions) {
      swModalEditions.innerHTML = '';
      if (product.freeEdition || product.paidEdition) {
        if (product.freeEdition) swModalEditions.appendChild(renderEditionBox('Free Edition', product.freeEdition, false));
        if (product.paidEdition) swModalEditions.appendChild(renderEditionBox('Pro Edition', product.paidEdition, true));
        swModalEditions.hidden = false;
      } else {
        swModalEditions.hidden = true;
      }
    }

    if (swModalActions) {
      swModalActions.innerHTML = '';
      const hasDownload = product.availability !== 'coming-soon' && isSafeUrl(product.downloadUrl);
      const hasProductUrl = isSafeUrl(product.productUrl);

      if (product.availability === 'free' && (hasDownload || hasProductUrl)) {
        const href = hasDownload ? product.downloadUrl : product.productUrl;
        const dlLabel = hasDownload ? getDownloadCtaLabel(product) : (product.ctaLabel || 'Get Free Software');
        const linkEl = appendActionLink(swModalActions, dlLabel, href, 'btn btn-primary btn-sm', dlLabel + ' — ' + product.name, hasDownload, product.downloadFilename);
        if (hasDownload) attachDownloadGuard(linkEl, product, swModalActions.parentElement);
      } else if (product.availability === 'free-paid') {
        if (hasDownload || hasProductUrl) {
          const freeHref = hasDownload ? product.downloadUrl : product.productUrl;
          const freeLabel = hasDownload ? getDownloadCtaLabel(product) : 'Start with Free Edition';
          const freeLink = appendActionLink(swModalActions, freeLabel, freeHref, 'btn btn-secondary btn-sm', freeLabel + ' — ' + product.name, hasDownload, product.downloadFilename);
          if (hasDownload) attachDownloadGuard(freeLink, product, swModalActions.parentElement);
        }
        const paidHref = product.paidEdition && isSafeUrl(product.paidEdition.url) ? product.paidEdition.url : null;
        if (paidHref) {
          appendActionLink(swModalActions, 'Get Pro Edition', paidHref, 'btn btn-primary btn-sm', 'Get Pro Edition — ' + product.name, false);
        } else {
          const enqBtn = document.createElement('button');
          enqBtn.type = 'button';
          enqBtn.className = 'btn btn-primary btn-sm';
          enqBtn.textContent = 'Enquire about Pro Edition';
          enqBtn.addEventListener('click', function () {
            closeSoftwareModal();
            prefillEnquiry(product.enquiryCategory || 'Commercial proposal', product.enquiryNote || ('I would like information about the Pro edition of ' + product.name + '.'));
          });
          swModalActions.appendChild(enqBtn);
        }
      } else if (product.availability === 'paid' && hasProductUrl) {
        appendActionLink(swModalActions, product.ctaLabel || 'View Pricing', product.productUrl, 'btn btn-primary btn-sm', (product.ctaLabel || 'View Pricing') + ' — ' + product.name, false);
      } else {
        const enqBtn = document.createElement('button');
        enqBtn.type = 'button';
        enqBtn.className = 'btn btn-primary btn-sm';
        enqBtn.textContent = product.availability === 'coming-soon' ? 'Notify Me on Release' : 'Request Pricing / Info';
        enqBtn.addEventListener('click', function () {
          closeSoftwareModal();
          prefillEnquiry(
            product.enquiryCategory || (product.availability === 'paid' ? 'Commercial proposal' : 'Product information'),
            product.enquiryNote || ('Enquiry regarding ' + product.name + '.')
          );
        });
        swModalActions.appendChild(enqBtn);
      }

      if (isSafeUrl(product.documentationUrl)) {
        const docLabel = product.documentationLabel || 'Documentation';
        appendActionLink(swModalActions, docLabel, product.documentationUrl, 'sw-sec-link', docLabel + ' — ' + product.name, false);
      }
      if (isSafeUrl(product.demoUrl)) {
        const demoLink = appendActionLink(swModalActions, 'View Demo', product.demoUrl, 'sw-sec-link', 'View demo for ' + product.name, false);
        if (product.demoUrl.startsWith('#')) {
          demoLink.addEventListener('click', function () { closeSoftwareModal(); });
        }
      }
    }

    swModal.hidden = false;
    document.body.style.overflow = 'hidden';
    if (swModalClose) swModalClose.focus();
  }

  if (swModal) {
    if (swModalClose) swModalClose.addEventListener('click', closeSoftwareModal);
    swModal.addEventListener('click', function (e) {
      if (e.target === swModal) closeSoftwareModal();
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !swModal.hidden) {
        closeSoftwareModal();
      }
    });
  }

  /* Software Grid */
  const softwareGrid = document.getElementById('softwareGrid');

  function buildProductCard(product) {
    const meta = getStatusMeta(product.availability);
    const card = document.createElement('article');
    card.className = 'software-card';
    card.setAttribute('data-availability', product.availability);
    card.setAttribute('data-category', product.category || '');

    const top = document.createElement('div');
    top.className = 'sw-card-top';
    const iconBox = document.createElement('div');
    iconBox.className = 'cell-icon';
    iconBox.setAttribute('aria-hidden', 'true');
    iconBox.appendChild(createSvgIcon(product.icon));
    top.appendChild(iconBox);

    const badge = document.createElement('span');
    badge.className = 'sw-status ' + meta.badgeClass;
    badge.textContent = meta.label;
    top.appendChild(badge);
    card.appendChild(top);

    const body = document.createElement('div');
    body.className = 'sw-card-body';

    const eyebrow = document.createElement('div');
    eyebrow.className = 'sw-meta';
    eyebrow.textContent = [product.category, product.productType].filter(Boolean).join(' · ');
    body.appendChild(eyebrow);

    const title = document.createElement('h3');
    title.className = 'sw-title';
    title.textContent = product.name;
    body.appendChild(title);

    const desc = document.createElement('p');
    desc.className = 'sw-desc';
    desc.textContent = product.description;
    body.appendChild(desc);

    if (product.availability === 'free-paid') {
      const edNote = document.createElement('p');
      edNote.className = 'sw-edition-note';
      edNote.textContent = meta.editionNote;
      body.appendChild(edNote);
    }

    if (product.price && product.availability !== 'coming-soon') {
      const priceEl = document.createElement('div');
      priceEl.className = 'sw-price';
      priceEl.textContent = product.price;
      body.appendChild(priceEl);
    }

    const specsLine = getSpecsText(product);
    if (specsLine) {
      const specs = document.createElement('div');
      specs.className = 'sw-specs';
      specs.textContent = specsLine;
      body.appendChild(specs);
    }

    card.appendChild(body);

    const actions = document.createElement('div');
    actions.className = 'sw-actions';

    const hasDownload = product.availability !== 'coming-soon' && isSafeUrl(product.downloadUrl);
    const hasProductUrl = isSafeUrl(product.productUrl);
    const ctaLabel = hasDownload ? getDownloadCtaLabel(product) : (product.ctaLabel || meta.defaultCta);

    if (product.availability === 'coming-soon') {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-secondary btn-sm sw-cta-btn';
      btn.textContent = ctaLabel;
      btn.setAttribute('aria-label', ctaLabel + ' — ' + product.name);
      btn.addEventListener('click', function () {
        if (hasProductUrl) {
          openSoftwareModal(product, btn);
        } else {
          prefillEnquiry(
            product.enquiryCategory || 'Product information',
            product.enquiryNote || ('Please notify me when ' + product.name + ' is available.')
          );
        }
      });
      actions.appendChild(btn);
    } else if (product.availability === 'free-paid') {
      if (hasProductUrl && !product.freeEdition && !product.paidEdition) {
        appendActionLink(actions, ctaLabel, product.productUrl, 'btn btn-primary btn-sm sw-cta-btn', ctaLabel + ' — ' + product.name, false);
      } else {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn btn-primary btn-sm sw-cta-btn';
        btn.textContent = ctaLabel;
        btn.setAttribute('aria-label', ctaLabel + ' — ' + product.name);
        btn.addEventListener('click', function () { openSoftwareModal(product, btn); });
        actions.appendChild(btn);
      }
    } else if (product.availability === 'paid') {
      if (hasProductUrl) {
        appendActionLink(actions, ctaLabel, product.productUrl, 'btn btn-primary btn-sm sw-cta-btn', ctaLabel + ' — ' + product.name, false);
      } else {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn btn-primary btn-sm sw-cta-btn';
        btn.textContent = ctaLabel;
        btn.setAttribute('aria-label', ctaLabel + ' — ' + product.name);
        btn.addEventListener('click', function () {
          prefillEnquiry(
            product.enquiryCategory || 'Commercial proposal',
            product.enquiryNote || ('I would like pricing details for ' + product.name + '.')
          );
        });
        actions.appendChild(btn);
      }
    } else {
      const targetHref = hasDownload ? product.downloadUrl : (hasProductUrl ? product.productUrl : null);
      if (targetHref) {
        const dlMeta = [ctaLabel, product.name, product.fileType, product.version ? 'v' + product.version : ''].filter(Boolean).join(' — ');
        const linkEl = appendActionLink(actions, ctaLabel, targetHref, 'btn btn-primary btn-sm sw-cta-btn', dlMeta, hasDownload, product.downloadFilename);
        if (hasDownload) attachDownloadGuard(linkEl, product, card);
      } else {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn btn-primary btn-sm sw-cta-btn';
        btn.textContent = ctaLabel;
        btn.setAttribute('aria-label', ctaLabel + ' — ' + product.name);
        btn.addEventListener('click', function () {
          prefillEnquiry(product.enquiryCategory || 'Product information', product.enquiryNote || ('Enquiry regarding ' + product.name + '.'));
        });
        actions.appendChild(btn);
      }
    }

    const secLinks = document.createElement('div');
    secLinks.className = 'sw-sec-links';
    if (isSafeUrl(product.documentationUrl)) {
      const docLabel = product.documentationLabel || 'User guide';
      appendActionLink(secLinks, docLabel, product.documentationUrl, 'btn btn-secondary btn-sm sw-guide-btn', docLabel + ' — ' + product.name, false);
    }
    if (isSafeUrl(product.demoUrl)) {
      appendActionLink(secLinks, 'Preview', product.demoUrl, 'sw-sec-link', 'Preview ' + product.name, false);
    }
    if (secLinks.childNodes.length) actions.appendChild(secLinks);

    card.appendChild(actions);
    return card;
  }

  function renderSoftwareCatalog(customCatalog) {
    if (!softwareGrid) return;
    const catalog = Array.isArray(customCatalog) ? customCatalog : SOFTWARE_CATALOG;
    softwareGrid.innerHTML = '';
    catalog.forEach(function (product) {
      softwareGrid.appendChild(buildProductCard(product));
    });
  }

  /* Software vs Tools section tabs */
  const tabSoftware = document.getElementById('tabSoftware');
  const tabTools = document.getElementById('tabTools');
  const panelSoftware = document.getElementById('panelSoftware');
  const panelTools = document.getElementById('panelTools');

  function setSectionMode(mode) {
    const showTools = mode === 'tools';
    if (tabSoftware) tabSoftware.setAttribute('aria-selected', showTools ? 'false' : 'true');
    if (tabTools) tabTools.setAttribute('aria-selected', showTools ? 'true' : 'false');
    if (panelSoftware) panelSoftware.hidden = showTools;
    if (panelTools) panelTools.hidden = !showTools;
  }

  if (tabSoftware && tabTools) {
    tabSoftware.addEventListener('click', function () { setSectionMode('software'); });
    tabTools.addEventListener('click', function () { setSectionMode('tools'); });
    [tabSoftware, tabTools].forEach(function (tabEl, idx, list) {
      tabEl.addEventListener('keydown', function (e) {
        if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
          e.preventDefault();
          const next = list[(idx + 1) % list.length];
          next.click();
          next.focus();
        }
      });
    });
    document.querySelectorAll('a[href="#software"], a[href="#software-catalogue"]').forEach(function (link) {
      link.addEventListener('click', function () { setSectionMode('software'); });
    });
  }

  renderSoftwareCatalog(SOFTWARE_CATALOG);
  window.VIZZNITY_SOFTWARE = {
    catalog: SOFTWARE_CATALOG,
    render: renderSoftwareCatalog,
    setMode: setSectionMode
  };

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
