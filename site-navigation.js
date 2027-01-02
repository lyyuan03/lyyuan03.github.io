(() => {
  const navs = Array.from(document.querySelectorAll(".global-site-nav"));
  if (!navs.length) return;

  const normalizedPath = (value) => {
    let path = String(value || "/").split("?")[0].split("#")[0];
    if (path.endsWith("/index.html")) path = path.slice(0, -10) || "/";
    return path;
  };

  const currentPath = normalizedPath(window.location.pathname);

  const installServicePageShell = () => {
    const serviceShellPaths = ["/services/naming.html", "/services/", "/services"];
    if (!serviceShellPaths.includes(currentPath)) return;

    import("/site-auth-nav.js?v=20261017-member-menu-2").catch((error) => {
      console.warn("信眾服務會員登入列載入失敗", error);
    });
  };

  installServicePageShell();

  const pruneUnfinishedServiceItems = (services) => {
    if (!services) return;
    services.querySelectorAll("a").forEach((link) => {
      const href = link.getAttribute("href") || "";
      if (href.includes("#deity-birthday") || href.includes("#chanting-blessing")) {
        link.closest("li")?.remove();
      }
    });
  };

  navs.forEach((nav) => {
    // 修習學院入口：放在「活動」之後，全站共用此腳本補入。
    if (!nav.querySelector("[data-academy-link]")) {
      const activityItem = nav.querySelector('[aria-controls="global-nav-activity"]')?.closest(".global-nav-item");
      if (activityItem) {
        const item = document.createElement("li");
        item.className = "global-nav-item";
        item.innerHTML = '<a class="global-nav-link" href="/academy/" data-academy-link>修習學院</a>';
        activityItem.after(item);
        if (currentPath.startsWith("/academy")) item.querySelector("a").setAttribute("aria-current", "page");
      }
    }

    // 線上課程總覽：放在「課程」子選單第一項，全站（含文選）共用此腳本補入。
    const courseList = nav.querySelector(".global-nav-sublist");
    if (courseList && !courseList.querySelector("[data-online-courses-link]")) {
      const onlineItem = document.createElement("li");
      onlineItem.innerHTML = '<a href="/academy/online.html" data-online-courses-link>線上課程總覽（八門）</a>';
      courseList.prepend(onlineItem);
      if (currentPath === "/academy/online.html") onlineItem.querySelector("a").setAttribute("aria-current", "page");
    }

    if (!nav.querySelector("#global-nav-services")) {
      const articleTrigger = nav.querySelector('[aria-controls="global-nav-articles"]');
      const articleItem = articleTrigger?.closest(".global-nav-item");
      const item = document.createElement("li");
      item.className = "global-nav-item";
      item.innerHTML = `
        <button class="global-nav-trigger" type="button" aria-haspopup="true" aria-expanded="false" aria-controls="global-nav-services">信眾服務</button>
        <ul class="global-nav-dropdown" id="global-nav-services">
          <li><a href="/services/">服務總覽</a></li>
          <li><a href="/services/naming.html">靈乩神示命名</a></li>
        </ul>`;
      if (articleItem) articleItem.before(item);
      else nav.querySelector(".global-nav-links")?.appendChild(item);
    }

    // 「宇色談靈修」影音專頁：放在「影音・社群」選單最上方，全站共用此腳本補入。
    const mediaMenu = nav.querySelector("#global-nav-media");
    if (mediaMenu && !mediaMenu.querySelector("[data-talks-link]")) {
      const label = document.createElement("li");
      label.className = "global-nav-group";
      label.textContent = "站內影音專區";
      const talksItem = document.createElement("li");
      talksItem.innerHTML = '<a href="/talks/" data-talks-link>宇色談靈修｜精選影音</a>';
      const shortsItem = document.createElement("li");
      shortsItem.innerHTML = '<a href="/shorts/">宇色談靈修｜短影音</a>';
      mediaMenu.prepend(label, shortsItem, talksItem);
      if (currentPath.startsWith("/shorts")) {
        shortsItem.querySelector("a").setAttribute("aria-current", "page");
        mediaMenu.closest(".global-nav-item")?.querySelector(":scope > .global-nav-trigger")?.classList.add("is-active");
      }
      if (currentPath === "/talks/" || currentPath === "/talks") {
        talksItem.querySelector("a").setAttribute("aria-current", "page");
        mediaMenu.closest(".global-nav-item")?.querySelector(":scope > .global-nav-trigger")?.classList.add("is-active");
      }
    }

    const activityMenu = nav.querySelector("#global-nav-activity");
    const annualLink = Array.from(activityMenu?.querySelectorAll("a") || [])
      .find((link) => normalizedPath(new URL(link.href, window.location.origin).pathname) === "/niandian.html");
    if (annualLink && !activityMenu.querySelector(".global-nav-annual-subitem")) {
      const annualSubitem = document.createElement("li");
      annualSubitem.className = "global-nav-annual-subitem";
      annualSubitem.innerHTML = '<a href="/preview-vokdayja/">丁未年（116年）年度點燈</a>';
      annualLink.closest("li")?.after(annualSubitem);
    }

    // Keep ritual registration subordinate to the regular-ritual overview across all pages.
    // The shared navigation script normalizes legacy static navigation markup.
    const activityRitualLink = Array.from(activityMenu?.querySelectorAll("a") || [])
      .find((link) => normalizedPath(new URL(link.href, window.location.origin).pathname) === "/lixing.html");
    const registrationLink = Array.from(activityMenu?.querySelectorAll("a") || [])
      .find((link) => normalizedPath(new URL(link.href, window.location.origin).pathname) === "/fahui.html");
    if (activityRitualLink && registrationLink) {
      const parentItem = activityRitualLink.closest("li");
      const registrationItem = registrationLink.closest("li");
      if (parentItem && registrationItem && !registrationItem.classList.contains("global-nav-ritual-subitem")) {
        registrationItem.classList.add("global-nav-ritual-subitem");
        registrationItem.setAttribute("data-parent", "lixing");
        parentItem.after(registrationItem);
      }
      // 已移除：不再在導覽列額外拉出「辭歲謝平安・圓燈總迴向法儀」。
      // 該法儀已包含在「報名法儀」頁面內，網友點進報名法儀即可查看，無需多一層位階。
    }

    const services = nav.querySelector("#global-nav-services");
    pruneUnfinishedServiceItems(services);
    if (services && currentPath.startsWith("/services")) {
      services.closest(".global-nav-item")?.querySelector(":scope > .global-nav-trigger")?.classList.add("is-active");
      services.querySelectorAll("a").forEach((link) => {
        const target = normalizedPath(new URL(link.href, window.location.origin).pathname);
        if ((currentPath === "/services/" || currentPath === "/services") && (target === "/services/" || target === "/services")) {
          link.setAttribute("aria-current", "page");
        } else if (currentPath === "/services/naming.html" && target === "/services/naming.html") {
          link.setAttribute("aria-current", "page");
        }
      });
    }
  });

  const closeNav = (nav, except = null) => {
    nav.querySelectorAll(".global-nav-item.is-open").forEach((item) => {
      if (item === except) return;
      item.classList.remove("is-open");
      item.querySelector(":scope > .global-nav-trigger")?.setAttribute("aria-expanded", "false");
    });
  };

  navs.forEach((nav) => {
    nav.querySelectorAll(".global-nav-trigger").forEach((trigger) => {
      const item = trigger.closest(".global-nav-item");
      if (!item) return;

      trigger.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        const willOpen = !item.classList.contains("is-open");
        closeNav(nav, item);
        item.classList.toggle("is-open", willOpen);
        trigger.setAttribute("aria-expanded", String(willOpen));
      });

      trigger.addEventListener("keydown", (event) => {
        if (event.key !== "ArrowDown") return;
        event.preventDefault();
        closeNav(nav, item);
        item.classList.add("is-open");
        trigger.setAttribute("aria-expanded", "true");
        item.querySelector(".global-nav-dropdown a")?.focus();
      });
    });

    nav.addEventListener("keydown", (event) => {
      if (event.key !== "Escape") return;
      const openItem = nav.querySelector(".global-nav-item.is-open");
      const trigger = openItem?.querySelector(":scope > .global-nav-trigger");
      closeNav(nav);
      trigger?.focus();
    });

    nav.addEventListener("focusout", (event) => {
      if (event.relatedTarget && nav.contains(event.relatedTarget)) return;
      closeNav(nav);
    });
  });

  document.addEventListener("click", () => navs.forEach((nav) => closeNav(nav)));
})();
