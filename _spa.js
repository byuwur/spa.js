"use strict";
/*
 * File: _spa.js
 * Desc: Manages the Single Page Application (SPA) functionality, including routing, state management, and AJAX loading of content.
 * Deps: jQuery, _functions.js
 * Copyright (c) 2026 Andrés Trujillo [Mateus] byUwUr
 */

/**
 * Initializes global object and assigns its properties.
 * This IIFE (Immediately Invoked Function Expression) ensures bySPA object exists globally
 * (typically on `window` in a browser) to avoid pollution and conflicts in the global namespace.
 * @param {Object} global - The global object, usually `window` in a browser.
 * @returns {unknown}
 */
(function (global) {
  // ===== INITIALIZATION =====
  global.bySPA = global.bySPA || {};
  const bySPA = global.bySPA;
  if (bySPA.initialized) return;
  const $ = global.jQuery;
  if (typeof $ !== "function") return console.error("Init _spa.js FAILED. No jQuery found.");

  // ===== METADATA =====
  bySPA.VERSION = "22"; // 2026-12-12

  // ===== STATE =====
  // Initializes values retrieved from localStorage and sets up environment variables.
  bySPA.URI = byStorage.getItem("URI") ?? "/";
  bySPA.URL = byStorage.getItem("URL") ?? bySPA.URI;
  bySPA._GET = parse_json(byStorage.getItem("_GET")) ?? {};
  bySPA._POST = parse_json(byStorage.getItem("_POST")) ?? {};
  bySPA.HISTORY_INDEX = -1;
  bySPA.APP_ENV = byStorage.getItem("APP_ENV") ?? "PROD";
  bySPA.APP_VERSION = byStorage.getItem("APP_VERSION") ?? "0.1by";

  // Bootstrap can fail before persisting the current application route table.
  bySPA.ROUTES = bySPA.ROUTES ?? parse_json(byStorage.getItem("ROUTES")) ?? {};
  bySPA.TO_HOME = byStorage.getItem("TO_HOME");
  bySPA.HOME_PATH = byStorage.getItem("HOME_PATH");
  bySPA.HISTORY_PATH = [];
  bySPA.NAVIGATION_ID = 0;

  // These properties can be previously initialized to be overriden
  bySPA.REQUEST_TIMEOUT = bySPA.REQUEST_TIMEOUT || 30000;
  const componentRequests = new WeakMap();
  let fileNavigation = false; // Flags if you come from a FILE route
  let errorNavigation = false; // A replaced document needs a clean runtime on Back.

  /*
   * === /spa.js/ only: static routing mode ===
   * /spa.php/ receives the active URI from PHP. Static /spa.js/ keeps the
   * browser routing mode in localStorage because there is no server rewrite.
   */
  bySPA.ROUTER_MODE = byStorage.getItem("ROUTER_MODE") ?? "hash";

  // ===== HELPERS =====
  /*
   * === /spa.js/ only: static browser support ===
   * These helpers handle fragment routes and file URLs in the static shell.
   */
  function hashToURL(hash) {
    hash = String(hash || "");
    const hashIndex = hash.indexOf("#/");
    if (hashIndex < 0) return null;
    return hash.slice(hashIndex + 1) || "/";
  }

  function browserURL(url) {
    const base = homeDirectory().slice(0, -1);
    const routeURL = bySPA.parseURL(url).url;
    if (window.location.protocol === "file:") return `#${routeURL}`;
    return bySPA.ROUTER_MODE !== "path" ? `${base}/#${routeURL}` : `${base}${routeURL}`;
  }

  /**
   * Update file-protocol history using the requested push or replacement behavior.
   * @param {string|URL} url URL to inspect, request, or display.
   * @param {boolean} [replace=false] Replace.
   * @returns {void}
   */
  function fileHistory(url, replace = false) {
    const routeURL = bySPA.parseURL(url).url;
    const hash = `#${routeURL}`;
    try {
      (replace ? history.replaceState : history.pushState).call(history, { index: bySPA.HISTORY_INDEX, url }, "");
    } catch (e) {
      if (bySPA.APP_ENV === "DEV") console.warn("fileHistory(): history state skipped.", e);
    }
    if (window.location.hash !== hash) {
      if (replace) window.location.replace(hash);
      else window.location.hash = routeURL;
    }
  }

  /**
   * Show the standalone notice when AJAX fragment loading cannot run over file URLs.
   * @returns {void}
   */
  function renderFileProtocolNotice() {
    if (!$("#spa-content").length)
      $("body").append(
        $(
          /* HTML */ `
            <main></main>
          `,
          { id: "spa-content" }
        )
      );
    $("#spa-content").html(/* HTML */ `
      <div style="min-height:100vh;display:flex;align-items:center;justify-content:center;padding:2rem;background:#0007;color:#fee;">
        <div style="max-width:42rem;">
          <h1>SPA.js needs HTTP</h1>
          <p>
            This shell opened from
            <code>file://</code>
            , so the browser blocked the HTML fragments and components that SPA.js loads with AJAX.
          </p>
          <p>
            Serve this folder from WAMP, Apache, or any small static server and open it through
            <code>http://localhost/...</code>
            .
          </p>
        </div>
      </div>
    `);
    hideLoader();
  }

  /**
   * Replaces one fragment and executes its scripts in source order. Ordered external scripts
   * and modules are awaited, script failures are non-fatal, and stale navigation stops the work.
   * @param {Element} target Element whose contents will be replaced.
   * @param {string} html Trusted application fragment HTML.
   * @param {number} navigationId Navigation generation that owns the fragment.
   * @param {boolean} replaceDocument Whether to intentionally replace the full document.
   * @param {function(): boolean} isCurrent Whether the request still owns this target.
   * @return {Promise<string|null>} Inserted HTML, or null when navigation ownership was lost.
   */
  async function setHTML(target, html, navigationId, replaceDocument = false, isCurrent = () => navigationId === bySPA.NAVIGATION_ID) {
    if (!isCurrent()) return null;
    // Keep scripts inert until their turn. jQuery HTML insertion would execute them immediately.
    let root;
    if (replaceDocument) {
      target.innerHTML = html;
      root = target;
    } else {
      const template = document.createElement("template");
      template.innerHTML = html;
      root = template.content;
    }
    const scripts = [...root.querySelectorAll("script")].map(function (script) {
      const placeholder = document.createComment("bySPA script");
      script.replaceWith(placeholder);
      return { script, placeholder };
    });
    if (!replaceDocument) target.replaceChildren(root);

    for (const item of scripts) {
      // Script failure -> continue. Stale navigation -> stop.
      if (!isCurrent() || !item.placeholder.isConnected) return null;
      const script = document.createElement("script");
      for (const attr of item.script.attributes) script.setAttribute(attr.name, attr.value);
      script.textContent = item.script.textContent;
      const hasSource = item.script.hasAttribute("src");
      const isModule = (item.script.getAttribute("type") || "").trim().toLowerCase() === "module";
      const waitForScript = hasSource || isModule;
      let settled;
      if (waitForScript)
        settled = new Promise(function (resolve) {
          const finish = function (failed) {
            script.removeEventListener("load", loaded);
            script.removeEventListener("error", failedToLoad);
            if (failed && hasSource && isCurrent()) console.error(`SPA fragment script failed to load: ${script.src || item.script.getAttribute("src")}`);
            resolve();
          };
          const loaded = function () {
            finish(false);
          };
          const failedToLoad = function () {
            finish(true);
          };
          script.addEventListener("load", loaded, { once: true });
          script.addEventListener("error", failedToLoad, { once: true });
        });

      item.placeholder.replaceWith(script);
      // Explicit async external scripts keep independent timing and do not delay the route.
      if (waitForScript && !(hasSource && item.script.hasAttribute("async"))) await settled;
    }
    return isCurrent() ? html : null;
  }

  let loaderFade;

  /** Use the CSS curve and hide the loader only after the browser finishes fading it. */
  function hideLoader() {
    const loader = $("#spa-loader");
    const duration = byCommon.GLOBAL_TRANSITION_DURATION;
    if (!loader.length || !duration || $("html").hasClass("no-motion")) return loader.hide();
    const easing = loader.css("--transition-timing") || "ease-in-out";
    loaderFade = loader[0].animate({ opacity: [1, 0] }, { duration, easing });
    loaderFade.onfinish = () => loader.hide();
  }

  /**
   * Updates local route variables in memory.
   * @param {object} state The current route state.
   * @returns {Object}
   */
  function setRouteState(state = {}) {
    bySPA.URI = state.path ?? bySPA.URI;
    bySPA.URL = state.url ?? bySPA.URL;
    bySPA._GET = state.get ?? bySPA._GET ?? {};
    bySPA._POST = state.post ?? bySPA._POST ?? {};
    return state;
  }

  function queryFromURL(url) {
    if (typeof url !== "string" || !url.includes("?")) return {};
    return Object.fromEntries(new URLSearchParams(url.slice(url.indexOf("?") + 1)));
  }

  /**
   * Pushes the current state to the browser's history stack.
   * @param {string} url The URL to push to the history stack.
   * @returns {void}
   */
  function historyPush(url) {
    bySPA.HISTORY_PATH = bySPA.HISTORY_PATH.slice(0, bySPA.HISTORY_INDEX + 1);
    bySPA.HISTORY_INDEX++;
    bySPA.HISTORY_PATH[bySPA.HISTORY_INDEX] = url;
    // ===== /SPA.JS/ ONLY: HASH/FILE HISTORY INSTEAD OF THE PHP PATH URL =====
    if (window.location.protocol === "file:") return fileHistory(url);
    history.pushState({ index: bySPA.HISTORY_INDEX, url }, "", browserURL(url));
  }

  /**
   * Replaces the current history state without creating a new entry.
   * @param {string} url The URL to store in the current history entry.
   * @returns {void}
   */
  function historyReplace(url) {
    if (bySPA.HISTORY_INDEX < 0) bySPA.HISTORY_INDEX = 0;
    bySPA.HISTORY_PATH[bySPA.HISTORY_INDEX] = url;
    // ===== /SPA.JS/ ONLY: HASH/FILE HISTORY INSTEAD OF THE PHP PATH URL =====
    if (window.location.protocol === "file:") return fileHistory(url, true);
    const section = bySPA.ROUTER_MODE === "path" && bySPA.NAVIGATION_ID === 1 && !window.location.hash.startsWith("#/") ? window.location.hash : "";
    history.replaceState({ index: bySPA.HISTORY_INDEX, url }, "", browserURL(url) + section);
  }

  /**
   * Validates if the querySelector input is valid for use
   * @param {string} selector The querySelector string to validate.
   * @return {boolean} Validity of the selector input
   */
  function validateQuerySelector(selector) {
    try {
      document.querySelector(selector);
      return true;
    } catch (e) {
      return false;
    }
  }

  /**
   * Parses a querySelector and creates a corresponding jQuery element.
   * @param {string} selector The querySelector string to parse. It supports tag name, ID, classes and attr.
   * @return {jQuery|false} Created element, or false when the selector is invalid.
   */
  function parseQuerySelector(selector) {
    if (!validateQuerySelector(selector)) return false;
    // Extract the tag, ID, classes and single-quoted attributes used to build a missing component element.
    const tag = selector.match(/^[a-z]+/i);
    const id = selector.match(/#[a-zA-Z0-9-_]+/);
    const classes = selector.match(/\.[a-zA-Z0-9-_]+/g);
    const attr = [...selector.matchAll(/\[([a-zA-Z0-9-_]+)='([^']*)'\]/g)];

    const _tag = tag ? tag[0] : "div";
    const $el = $(`<${_tag}>`);

    if (id) $el.attr("id", id[0].slice(1));
    if (classes) $el.addClass(classes.map((cls) => cls.slice(1)).join(" "));
    attr.forEach((a) => $el.attr(a[1], a[2]));
    return $el;
  }

  /**
   * Validates the ID of a querySelector to check in a element with that ID exists
   * @param {string} selector The querySelector string to validate.
   * @return {number|false} Matching element count, or false when the selector has no ID.
   */
  function componentIdExists(selector) {
    const id = selector.match(/#[a-zA-Z0-9-_]+/);
    if (!id) {
      console.warn(`Insert a valid ID to search if a component exists...`);
      return false;
    }
    return $(id[0]).length;
  }

  /**
   * Routes the given URI within the SPA, managing state and navigation.
   * Route GET values override /$/ parameters, which override ordinary query values.
   * @param {string} [uri="/"] Application URI to resolve.
   * @return {Object|null} Resolved route/state data, or null for an unknown path.
   */
  function routeURL(uri = "/") {
    // Parse the URI into path and parameters
    const { path, params, query, url } = bySPA.parseURL(uri);
    // Check if the path exists in the defined routes
    if (!Object.prototype.propertyIsEnumerable.call(bySPA.ROUTES, path)) return null;
    const route = bySPA.ROUTES[path] ?? {};
    // ===== /SPA.JS/ ONLY: PRESERVE ROUTE URI QUERY STRINGS AND LANGUAGE GET HOOKS =====
    // Application configuration is authoritative: route > /$/ params > query.
    const get = { ...query, ...params, ...queryFromURL(route?.URI), ...(route?.GET ?? {}) };
    if (typeof bySPA.prepareRouteGet === "function") bySPA.prepareRouteGet(get, { path, route, params, query });
    // Keep POST as a compatibility alias for existing static route tables.
    // DATA is preferred and still travels through the GET-based static request.
    const post = { ...(route?.POST ?? {}), ...(route?.DATA ?? {}) };
    // Determine the final URI based on the route
    uri = route?.URI;
    // Determine the correct URI if it's not explicitly set
    if (uri == "") {
      // ===== /SPA.JS/ ONLY: KEEP EMPTY URI ROUTES FROM LOSING THE CURRENT PAGE =====
      const currentURI = bySPA._GET?.uri || bySPA.URI || "/";
      get.uri = bySPA.ROUTES[currentURI]?.URI ? currentURI : "/";
      uri = bySPA.ROUTES[get.uri]?.URI ? bySPA.ROUTES[get.uri]?.URI : bySPA.ROUTES["/"]?.URI;
    } else get.uri = path;
    setRouteState({ path, url, get, post });
    const contentRoute = bySPA.ROUTES[get.uri]?.URI ? bySPA.ROUTES[get.uri] : bySPA.ROUTES["/"];
    const metadata = route.METADATA ?? (route.URI === "" ? contentRoute?.METADATA : undefined);
    return { path, url, uri, file: route?.FILE, get, post, component: route?.COMPONENT, metadata };
  }

  // Clicks and sidebar selection use the same application URL, including the mount.
  function linkURL(link) {
    if ((link.target && link.target !== "_self") || $(link).is('[download], [custom-folder="true"]')) return null;
    const href = $(link).attr("href");
    if (!href || href.startsWith("javascript:")) return null;
    if (href.startsWith("#") && !href.startsWith("#/")) return null;
    try {
      const absolute = new URL(link.href);
      if (absolute.origin != window.location.origin) return null;
      const home = new URL(`${bySPA.HOME_PATH.replace(/\/$/, "")}/`, document.baseURI);
      const basePath = home.pathname.replace(/\/$/, "");
      const insideHome = absolute.pathname === basePath || absolute.pathname.startsWith(home.pathname);
      // Ordinary fragments belong to browser navigation or byCommon scrolling.
      if (absolute.hash && !absolute.hash.startsWith("#/")) return null;
      const candidate = bySPA.parseURL(`${absolute.pathname}${absolute.search}`).path;
      if (!insideHome && (absolute.hash || !Object.prototype.hasOwnProperty.call(bySPA.ROUTES, candidate))) return null;
      return hashToURL(absolute.hash) ?? `${insideHome ? absolute.pathname.slice(basePath.length) || "/" : absolute.pathname}${absolute.search}`;
    } catch {
      return null;
    }
  }

  function updateSidebar(path) {
    const $links = $("#bywr-sidebar .bywr-sidebar-options a.bywr-sidebar-option[href]");
    if (!$links.length) return;
    $links.removeClass("active");
    // Server-rendered menus can identify the canonical link for an alias.
    const $page = $links.filter('[aria-current="page"]');
    if ($page.length) {
      $page.addClass("active");
      return;
    }
    $links
      .filter(function () {
        const url = linkURL(this);
        return url && bySPA.parseURL(url).path === path;
      })
      .addClass("active");
  }

  /**
   * Runs page/component lifecycle hooks after dynamic content is swapped.
   * @param {object} routing The loaded route data, including its navigationId.
   * @returns {void}
   */
  function afterLoad(routing) {
    if (typeof byCommon !== "undefined" && typeof byCommon.init === "function") byCommon.init();
    if (routing.navigationId !== bySPA.NAVIGATION_ID) return;
    updateSidebar(routing.get.uri);
    if (routing.metadata) apply_route_metadata(routing.metadata);
    document.dispatchEvent(new CustomEvent("bySPA:load", { detail: routing }));
  }

  // ===== LIFECYCLE =====
  /**
   * Initialize this component once using its current state and available dependencies.
   * @returns {void}
   */
  function init() {
    // Log debug information if in development mode
    console.log("SPA_VERSION=", bySPA.VERSION);
    console.log("APP_VERSION=", bySPA.APP_VERSION);
    if (bySPA.APP_ENV === "DEV") {
      console.log("TO_HOME=", bySPA.TO_HOME);
      console.log("HOME_PATH=", bySPA.HOME_PATH);
      console.log("URI=", bySPA.URI);
      console.log("URL=", bySPA.URL);
      console.log("ROUTES=", bySPA.ROUTES);
      console.log("_GET=", bySPA._GET);
      console.log("_POST=", bySPA._POST);
      console.log("HISTORY_INDEX=", bySPA.HISTORY_INDEX);
      console.log("HISTORY_PATH=", bySPA.HISTORY_PATH);
      // ===== /SPA.JS/ ONLY =====
      console.log("ROUTER_MODE=", bySPA.ROUTER_MODE);
    }
    // A dictionary can replace sidebar hrefs after the page has loaded.
    $(document).on("byCommon:language.bySPA", () => updateSidebar(bySPA._GET.uri));
    // Handles the popstate event for navigating through browser history.
    $(window).on("popstate.bySPA", function (event) {
      const e = event.originalEvent || event;
      if (errorNavigation) return window.location.reload();
      if (!e.state) return;
      bySPA.HISTORY_INDEX = e.state.index;
      bySPA.load(e.state.url ?? bySPA.HISTORY_PATH[bySPA.HISTORY_INDEX], { push: false });
      if (bySPA.APP_ENV === "DEV") console.log("HISTORY_INDEX=", bySPA.HISTORY_INDEX, "; HISTORY_PATH=", bySPA.HISTORY_PATH);
    });
    // Attaches click event handlers to links for SPA navigation.
    $(document).on("click", "a[href]", function (e) {
      if (e.defaultPrevented || (typeof e.isDefaultPrevented === "function" && e.isDefaultPrevented()) || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const nextURL = linkURL(this);
      if (!nextURL) return;
      e.preventDefault();
      bySPA.load(nextURL);
    });
    // Reload the SPA when returning from a full FILE navigation via the browser cache.
    $(window).on("pageshow.bySPA", function (event) {
      const e = event.originalEvent || event;
      if (!e.persisted || !fileNavigation) return;
      fileNavigation = false;
      window.location.reload();
    });
    // Consume bootstrap failure once, before considering any saved route.
    const initialError = bySPA.ROUTER_ERROR;
    delete bySPA.ROUTER_ERROR;
    byStorage.removeItem("ROUTER_ERROR");
    bySPA.load(initialError ? initialError.url : `${bySPA.URL}`, { replace: true });
    // ===== /SPA.JS/ ONLY: HASH ROUTES DO NOT EMIT POPSTATE CONSISTENTLY =====
    $(window).on("hashchange.bySPA", function () {
      if (errorNavigation) return;
      if (bySPA.ROUTER_MODE === "path") return;
      const nextURL = hashToURL(window.location.hash);
      if (!nextURL || nextURL === bySPA.URL) return;
      bySPA.load(nextURL, { push: false, replace: true });
    });
  }

  /** Keep relative requests inside the application directory, including nested deployments. */
  function homeDirectory() {
    const home = String(bySPA.HOME_PATH || window.location.origin);
    return home.endsWith("/") ? home : home + "/";
  }

  // ===== PUBLIC API =====
  /**
   * Builds a static fragment URL while preserving query parameters already present in the route URI.
   * @param {string} path Fragment path, optionally containing a query string.
   * @param {Object} [get={}] Additional request values. These replace matching URI query values.
   * @return {string} Absolute request URL, safe for nested deployments.
   */
  bySPA.buildRequestURL = function (path, get = {}) {
    const base = homeDirectory();
    const requestPath = String(path || "/null");
    // Strip all leading slashes so a relative route cannot switch hosts or escape the mount.
    const target = /^[a-z][a-z0-9+.-]*:\/\//i.test(requestPath) ? new URL(requestPath) : new URL(requestPath.replace(/^\/+/, ""), base);
    const search = new URLSearchParams(target.search);
    Object.entries(get || {}).forEach(function ([key, value]) {
      if (value === undefined || value === null) return;
      search.set(key, value);
    });
    target.search = search.toString();
    return target.href;
  };

  /**
   * Parses the given URI into a path and associated parameters.
   * @param {string} uri The URI to parse.
   * @return {object} An object containing the path and parameters.
   */
  bySPA.parseURL = function (uri = "/") {
    uri = String(uri || "/").trim();
    if (uri.includes("://")) {
      try {
        const parsed = new URL(uri);
        // ===== /SPA.JS/ ONLY: ACCEPT HASH ROUTES IN FULL BROWSER URLS =====
        uri = hashToURL(parsed.hash) ?? parsed.pathname + parsed.search;
      } catch (e) {
        uri = "/";
      }
    } else {
      // ===== /SPA.JS/ ONLY: ACCEPT "#/ROUTE" LINKS AS ROUTE URLS =====
      uri = hashToURL(uri) ?? (uri.split("#", 1)[0] || "/");
    }
    const queryIndex = uri.indexOf("?");
    const pathInput = queryIndex < 0 ? uri : uri.slice(0, queryIndex);
    const queryInput = queryIndex < 0 ? "" : uri.slice(queryIndex + 1);
    // Ensure the URI starts with a "/" and doesn't end with one
    let pathUri = pathInput || "/";
    if (!pathUri.startsWith("/")) pathUri = "/" + pathUri;
    while (pathUri.length > 1 && pathUri.endsWith("/")) pathUri = pathUri.substring(0, pathUri.length - 1);
    const query = Object.fromEntries(new URLSearchParams(queryInput));
    const url = `${pathUri}${queryInput ? `?${queryInput}` : ""}`;
    // Handle URI parameters if present
    if (!pathUri.includes("/$/")) return { path: pathUri, params: {}, query, url };
    const [path, param] = pathUri.split("/$/", 2);
    const keyValuePairs = param.split("/");
    const params = {};
    // Iterate over the parameters and store them as key-value pairs
    for (let i = 0; i < keyValuePairs.length; i += 2)
      if (keyValuePairs[i + 1] !== undefined) {
        try {
          params[decodeURIComponent(keyValuePairs[i])] = decodeURIComponent(keyValuePairs[i + 1]);
        } catch (e) {
          params[keyValuePairs[i]] = keyValuePairs[i + 1];
        }
      }
    return { path, params, query, url };
  };

  /**
   * Displays a standalone error page by intentionally replacing the full document.
   * Ordered scripts finish before temporary SPA error state is discarded.
   * @param {number} status HTTP status code.
   * @param {string} custom_error_message A custom error message to display.
   * @param {number} navigationId Navigation generation that owns the error.
   * @return {jQuery.Promise<string|null>} Error-fragment request result.
   */
  bySPA.errorPage = function (status, custom_error_message = "", navigationId = bySPA.NAVIGATION_ID) {
    // ===== /SPA.JS/ ONLY: STATIC ERROR FRAGMENT INSTEAD OF PHP _ERROR.PHP =====
    const paths = [bySPA.ERROR_PATH, `${bySPA.HOME_PATH}/_error.html`, `${bySPA.HOME_PATH}/spa.js/_error.html`, `${bySPA.HOME_PATH}/../_error.html`].filter(Boolean);
    /**
     * Render the current accepted data into this component's owned DOM.
     * @param {unknown} data Data delivered to this operation.
     * @returns {Promise<unknown>} The resulting asynchronous value.
     */
    const render = async function (data) {
      // A late error must not replace content belonging to a newer route.
      if (navigationId !== bySPA.NAVIGATION_ID) return null;
      // Temporarily expose bySPA variables to the error page.
      bySPA.ERROR_STATUS = status;
      bySPA.ERROR_MESSAGE = custom_error_message;
      errorNavigation = true;
      // Full-document replacement is intentional.
      const inserted = await setHTML(document.documentElement, data, navigationId, true);
      // A newer navigation took ownership while error scripts were loading.
      if (inserted === null || navigationId !== bySPA.NAVIGATION_ID) return null;
      delete bySPA.ERROR_STATUS;
      delete bySPA.ERROR_MESSAGE;

      return inserted;
    };
    /**
     * Request the configured error document for the failed resource.
     * @param {string} path Path to normalize or resolve.
     * @returns {Promise<unknown>} The resulting asynchronous value.
     */
    const requestError = async function (path) {
      try {
        const data = await $.ajax({
          url: `${path}${path.includes("?") ? "&" : "?"}e=${status}`,
          // Static error pages use GET, including their fallback candidates.
          type: "GET",
          data: { custom_error_message },
          dataType: "text",
          timeout: bySPA.REQUEST_TIMEOUT
        });
        return await render(data);
      } catch {
        // A missing candidate is not the error page; the loop tries the next one.
        return null;
      }
    };
    /**
     * Complete navigation through the framework's existing error fallback.
     * @returns {Promise<null>} The resulting asynchronous value.
     */
    const loadError = async function () {
      let data = null;
      for (const path of paths) {
        data = await requestError(path);
        if (navigationId !== bySPA.NAVIGATION_ID) return null;
        if (data) return data;
      }
      return data;
    };
    return $.when(loadError());
  };

  /**
   * Reloads a specific component to its elementID via an AJAX request.
   * @param {string} component The selector for the component to reload.
   * @param {string} file The file path to load the content from.
   * @param {object} get The GET parameters to pass.
   * @param {object} post The POST parameters to pass.
   * @param {number} navigationId Navigation generation that owns the component request.
   * @return {jQuery.Promise<string|null>|jQuery|undefined} Component request or immediate clear/validation result.
   */
  bySPA.reloadComponent = function (component, file, get, post, navigationId = bySPA.NAVIGATION_ID) {
    if (navigationId !== bySPA.NAVIGATION_ID) return;
    if (!component.includes("#")) return console.warn(`Can't use Component: ID${bySPA.APP_ENV === "DEV" ? ` ${component}` : ""} isn't valid`);
    if (!validateQuerySelector(component)) return console.warn(`Can't use Component: ${bySPA.APP_ENV === "DEV" ? component : ""} isn't valid`);
    if (!componentIdExists(component)) {
      console.warn(`Component ${bySPA.APP_ENV === "DEV" ? `(${component})` : " "} missing. Creating and appending to the body...`);
      if ($("#spa-content").length) $(parseQuerySelector(component)).insertBefore("#spa-content");
      else $("body").append(parseQuerySelector(component));
    }
    // If there's a component, extract the ID
    const componentId = component.match(/#[a-zA-Z0-9-_]+/)[0];
    const target = $(componentId)[0];
    const request = (componentRequests.get(target) || 0) + 1;
    componentRequests.set(target, request);
    const isCurrent = () => navigationId === bySPA.NAVIGATION_ID && componentRequests.get(target) === request && target.isConnected;
    if (!file || file == "null") return $(target).html("");
    return $.ajax({
      url: bySPA.buildRequestURL(file, { ...get, uri: false }),
      // ===== /SPA.JS/ ONLY: GET BY DEFAULT FOR STATIC NATURE =====
      type: "GET",
      data: { ...post },
      dataType: "text",
      timeout: bySPA.REQUEST_TIMEOUT
    })
      .then(function (data) {
        if (!isCurrent()) return null;
        return setHTML(target, data, navigationId, false, isCurrent);
      })
      .catch(function (xhr, status, error) {
        if (!isCurrent()) return null;
        console.warn(`Error (component): ${xhr?.status} ${status} ${error}`, bySPA.APP_ENV == "DEV" ? xhr : "");
        $(target).html("");
        return null;
      });
  };

  /**
   * Loads the SPA content for the given URL, optionally pushing the state to history.
   * @param {string} url The URL to load.
   * Each call owns a new navigation generation; older page, component, error,
   * loader, language, and lifecycle results cannot mutate the current route.
   * Emits bySPA:before-unload, followed by bySPA:load or bySPA:error.
   * @param {object} mode History handling options (`push` and `replace`).
   * @return {jQuery.Promise<string|null>|void} Page request, error request, or direct file navigation.
   */
  bySPA.load = function (url, mode = { push: true }) {
    const navigationId = ++bySPA.NAVIGATION_ID;
    const historyMode = typeof mode === "object" ? mode : {};
    document.dispatchEvent(new CustomEvent("bySPA:before-unload", { detail: { navigationId, url } }));
    // Public listeners can synchronously hand ownership to a newer navigation.
    if (navigationId !== bySPA.NAVIGATION_ID) return $.when(null);
    // Log debug information if in development mode
    if (bySPA.APP_ENV === "DEV") console.log(`loadSPA("${url}", ${parse_json(mode)})`);
    loaderFade?.cancel();
    $("#spa-loader").show();
    const routing = routeURL(`${url}`);
    apply_route_metadata();
    if (routing?.metadata && !routing.file) apply_route_metadata(routing.metadata);
    // If routing fails, return early
    if (!routing) {
      const error = `Route "${url}" does not exist.`;
      document.dispatchEvent(new CustomEvent("bySPA:error", { detail: { navigationId, url, status: 404, error } }));
      if (navigationId !== bySPA.NAVIGATION_ID) return $.when(null);
      return bySPA.errorPage(404, error, navigationId).always(function () {
        if (navigationId === bySPA.NAVIGATION_ID) hideLoader();
      });
    }
    const { path, uri, file, get, post, component } = routing;
    // If a file is specified in the route, navigate to it directly
    // ===== /SPA.JS/ ONLY: STATIC-SAFE FILE ROUTE URL =====
    if (file) {
      fileNavigation = true;
      return (window.location = bySPA.buildRequestURL(file));
    }
    if (historyMode.push) historyPush(`${url}`);
    if (historyMode.replace) historyReplace(`${url}`);
    $("#spa-content").html("");
    // ===== /SPA.JS/ ONLY: BROWSERS BLOCK AJAX FRAGMENT LOADING FROM FILE:// =====
    if (window.location.protocol === "file:") {
      renderFileProtocolNotice();
      return $.when(null);
    }
    if (bySPA.APP_ENV === "DEV") console.log("routeURL(): PATH=", path, "; URI=", uri, "; FILE=", file, "; _GET=", get, "; _POST=", post, "; COMPONENT=", component);
    // If the SPA container is missing, create the element
    if (!$("#spa-content").length) {
      // Checks for reloadComponent to continue, if not: reload completely
      if (!bySPA.reloadComponent) return window.location.reload();
      console.warn("Main Component (main#spa-content) missing. Creating and appending to the body...");
      $("body").append(
        $(
          /* HTML */ `
            <main></main>
          `,
          {
            id: "spa-content"
          }
        )
      );
    }
    // Reload each component associated with the route
    const componentLoads = [];
    for (let key in component || {}) componentLoads.push(bySPA.reloadComponent(key, component[key], get, post, navigationId));
    // Observe failures immediately while the page request and scripts continue independently.
    const componentsReady = Promise.allSettled(componentLoads);
    // Retrieve the page data
    return $.ajax({
      // ===== /SPA.JS/ ONLY: STATIC-SAFE PAGE FRAGMENT URL =====
      url: bySPA.buildRequestURL(uri ?? "/null", get),
      // ===== /SPA.JS/ ONLY: GET BY DEFAULT FOR STATIC NATURE =====
      type: "GET",
      data: { ...post },
      dataType: "text",
      timeout: bySPA.REQUEST_TIMEOUT
    })
      .then(async function (data) {
        // Only the current navigation may insert content or complete the route lifecycle.
        if (navigationId !== bySPA.NAVIGATION_ID) return null;
        const inserted = await setHTML($("#spa-content")[0], data, navigationId);
        if (inserted === null) return null;
        await componentsReady;
        if (navigationId === bySPA.NAVIGATION_ID) afterLoad({ ...routing, navigationId });
        return data;
      })
      .catch(function (xhr, status, error) {
        if (navigationId !== bySPA.NAVIGATION_ID) return null;
        apply_route_metadata();
        console.error(`Error (SPA): ${xhr?.status} ${status} ${error}`, bySPA.APP_ENV == "DEV" ? xhr : "");
        // ===== /SPA.JS/ ONLY: XHR CAN FAIL BEFORE RESPONSETEXT EXISTS IN STATIC MODE =====
        document.dispatchEvent(
          new CustomEvent("bySPA:error", {
            detail: { navigationId, url, status: xhr?.status || 0, error }
          })
        );
        if (navigationId !== bySPA.NAVIGATION_ID) return null;
        $("#spa-content").html(
          xhr?.responseText ||
            /* HTML */ `
              <pre>Error (SPA): ${xhr?.status || 0} ${status || ""} ${error || ""}</pre>
            `
        );
        return null;
      })
      .always(function () {
        if (navigationId === bySPA.NAVIGATION_ID) hideLoader();
      });
  };

  // ===== STARTUP =====
  // Mark installed before initial loading can execute fragment scripts that import the runtime again.
  bySPA.initialized = true;
  init();
})(typeof window !== "undefined" ? window : this);
