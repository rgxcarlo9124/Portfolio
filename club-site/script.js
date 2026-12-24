(() => {
  const menuToggle = document.getElementById("menuToggle");
  const mobileDrawer = document.getElementById("mobileDrawer");
  const openSignupBtn = document.getElementById("openSignupBtn");
  const closeSignupBtn = document.getElementById("closeSignupBtn");
  const cancelSignupBtn = document.getElementById("cancelSignupBtn");
  const signupDialog = document.getElementById("signupDialog");
  const signupForm = document.getElementById("signupForm");
  const toastEl = document.getElementById("toast");

  // Mobile drawer toggle
  const setDrawerOpen = (open) => {
    if (!menuToggle || !mobileDrawer) return;
    menuToggle.setAttribute("aria-expanded", String(open));
    menuToggle.setAttribute("aria-label", open ? "Close navigation menu" : "Open navigation menu");
    mobileDrawer.hidden = !open;
  };

  menuToggle?.addEventListener("click", () => setDrawerOpen(Boolean(mobileDrawer?.hidden)));
  mobileDrawer?.querySelectorAll("a").forEach((link) => {
    link.addEventListener("click", () => setDrawerOpen(false));
  });

  window.addEventListener("resize", () => {
    if (window.innerWidth > 720 && mobileDrawer && !mobileDrawer.hidden) {
      setDrawerOpen(false);
    }
  });

  // Active section highlight
  const sections = document.querySelectorAll("main section[id]");
  const navLinks = document.querySelectorAll(".nav-link");
  if ("IntersectionObserver" in window && sections.length) {
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          const id = entry.target.getAttribute("id");
          navLinks.forEach((link) => {
            link.classList.toggle("is-active", link.getAttribute("href") === `#${id}`);
          });
        });
      },
      { rootMargin: "-35% 0px -55% 0px" }
    );
    sections.forEach((sec) => observer.observe(sec));
  }

  // Scroll reveal
  const reveals = document.querySelectorAll(".reveal");
  if ("IntersectionObserver" in window && reveals.length) {
    const revObserver = new IntersectionObserver(
      (entries, obs) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-visible");
            obs.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.1 }
    );
    reveals.forEach((el) => revObserver.observe(el));
  } else {
    reveals.forEach((el) => el.classList.add("is-visible"));
  }

  // Toast helper
  let toastTimer = null;
  const showToast = (msg) => {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.classList.add("is-visible");
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => {
      toastEl.classList.remove("is-visible");
    }, 3600);
  };

  // Interactive demo signup modal
  const closeDialog = () => {
    if (signupDialog?.open) signupDialog.close();
  };

  openSignupBtn?.addEventListener("click", () => {
    if (typeof signupDialog?.showModal === "function") {
      signupDialog.showModal();
    } else {
      showToast("Demo signup form — connect a real Google Form before publishing.");
    }
  });

  closeSignupBtn?.addEventListener("click", closeDialog);
  cancelSignupBtn?.addEventListener("click", closeDialog);
  signupDialog?.addEventListener("click", (event) => {
    if (event.target === signupDialog) closeDialog();
  });

  signupForm?.addEventListener("submit", (event) => {
    event.preventDefault();
    const name = (document.getElementById("demoName")?.value || "").trim() || "Visitor";
    const track = document.getElementById("demoTrack")?.value || "ByteCraft Society";
    closeDialog();
    signupForm.reset();
    showToast(`Demo preview only: thanks ${name}! (${track} — no data was saved.)`);
  });
})();
