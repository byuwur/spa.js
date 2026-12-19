"use strict";
/*
 * File: _routes.js
 * Desc: Defines the routing map for the application, including URIs, GET/POST parameters, and associated components.
 * Deps: none
 * Copyright (c) 2026 Andrés Trujillo [Mateus] @byUwUr
 */

(function (global) {
  // ===== INITIALIZATION =====
  global.bySPA = global.bySPA || {};
  const bySPA = global.bySPA;
  if (bySPA.initialized) return;

  // ===== ROUTE NAMES =====
  // URIs
  const ROUTE_ROOT = "/";

  const ROUTE_HOME_ES = "inicio";
  const ROUTE_PAGE_ES = "pagina";
  const ROUTE_HOME_EN = "home";
  const ROUTE_PAGE_EN = "page";
  const ROUTE_HOME_JA = "ja/home";
  const ROUTE_PAGE_JA = "ja/page";
  const ROUTE_VIDEO = "video";
  const ROUTE_DOTVIEW = "dotview";
  const ROUTE_WEBSOCKET = "socket";
  const ROUTE_PDF = "pdf";
  const ROUTE_KIT = "kit";

  let ROUTE_HOME = "inicio";
  let ROUTE_PAGE = "pagina";

  switch (bySPA.APP_LANG) {
    case "es":
    default:
      ROUTE_HOME = "inicio";
      ROUTE_PAGE = "pagina";
      break;
    case "en":
      ROUTE_HOME = "home";
      ROUTE_PAGE = "page";
      break;
    case "ja":
      ROUTE_HOME = "ja/home";
      ROUTE_PAGE = "ja/page";
      break;
  }

  const ROUTE_ES = "es";
  const ROUTE_EN = "en";
  const ROUTE_JA = "ja";
  const ROUTE_ERROR = "error";
  const ROUTE_LOGIN = "login";
  const ROUTE_LOGOUT = "logout";
  const ROUTE_DEMO = "demo";

  // Default components to include on each route
  const COMPONENTS_EMPTY = { COMPONENT: { "nav#spa-nav": "", "footer#spa-foot": "" } };
  // ===== ROUTE COMPONENTS =====
  const ROOT_COMPONENTS = { COMPONENT: { "nav#spa-nav": "/sidebar.html", "footer#spa-foot": "" } };

  // Route definitions
  bySPA.ROUTES = {
    // "/"
    [`${ROUTE_ROOT}`]: { URI: `/main.example.html`, ...ROOT_COMPONENTS },
    [`/${ROUTE_ES}`]: { URI: ``, GET: { lang: "es" }, ...ROOT_COMPONENTS },
    [`/${ROUTE_EN}`]: { URI: ``, GET: { lang: "en" }, ...ROOT_COMPONENTS },
    [`/${ROUTE_JA}`]: { URI: ``, GET: { lang: "ja" }, ...ROOT_COMPONENTS },
    [`/${ROUTE_HOME_ES}`]: { URI: `/main.example.html`, GET: { lang: "es" }, ...ROOT_COMPONENTS },
    [`/${ROUTE_HOME_EN}`]: { URI: `/main.example.html`, GET: { lang: "en" }, ...ROOT_COMPONENTS },
    [`/${ROUTE_HOME_JA}`]: { URI: `/main.example.html`, GET: { lang: "ja" }, ...ROOT_COMPONENTS },
    [`/${ROUTE_PAGE_ES}`]: { URI: `/page.example.html`, GET: { lang: "es" }, ...ROOT_COMPONENTS },
    [`/${ROUTE_PAGE_EN}`]: { URI: `/page.example.html`, GET: { lang: "en" }, ...ROOT_COMPONENTS },
    [`/${ROUTE_PAGE_JA}`]: { URI: `/page.example.html`, GET: { lang: "ja" }, ...ROOT_COMPONENTS },
    [`/${ROUTE_VIDEO}`]: { URI: `/video.example.html`, ...ROOT_COMPONENTS },
    [`/${ROUTE_KIT}`]: {
      URI: "/kit.html",
      ...ROOT_COMPONENTS,
      METADATA: {
        title: "UI Kit | SPA.js",
        description: "Explore the controls, layouts and themes included with SPA.js.",
        canonical: "https://byuwur.co/spa.js/demo/kit/"
      }
    },
    [`/${ROUTE_DOTVIEW}`]: {
      URI: "/dotview.html",
      ...ROOT_COMPONENTS,
      METADATA: {
        title: "dotview | SPA.js",
        description: "Try the eight .view libraries and the Markdown editor.",
        canonical: "https://byuwur.co/spa.js/demo/dotview/"
      }
    },
    [`/${ROUTE_PDF}`]: { FILE: `/img/pdf/sample.pdf` }
  };

  localStorage.setItem("ROUTES", JSON.stringify(bySPA.ROUTES));
})(typeof window !== "undefined" ? window : this);
