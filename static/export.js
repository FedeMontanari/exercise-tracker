// CSV export that doesn't get stuck in an iPhone home-screen web app.
//
// A home-screen app has no back button, so following a link to a .csv
// replaces the whole app with a file preview you can't leave. So when
// running as a home-screen app, this script takes over the export links:
//
//   - Over https, it fetches the CSV and hands it to the iOS share sheet
//     (Save to Files, AirDrop, Mail, Numbers…).
//   - Over plain http (e.g. http://raspberrypi:8080), iOS doesn't offer the
//     share sheet to web pages at all, and a home-screen app can't download
//     files. So it offers to copy the download link for Safari instead,
//     where downloading works normally.
//
// Everywhere else (a normal browser tab) the links are plain downloads and
// this script does nothing.
(() => {
  const standalone =
    navigator.standalone === true || window.matchMedia("(display-mode: standalone)").matches;
  if (!standalone) return;

  const status = document.getElementById("export-status");

  function show(...content) {
    status.replaceChildren(...content);
    status.hidden = content.length === 0;
  }

  function button(label, onClick) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "primary";
    b.textContent = label;
    b.addEventListener("click", onClick);
    return b;
  }

  function paragraph(text) {
    const p = document.createElement("p");
    p.textContent = text;
    return p;
  }

  // The server names the file in its Content-Disposition header.
  function filenameFrom(response) {
    const match = /filename="([^"]+)"/.exec(response.headers.get("Content-Disposition") || "");
    return match ? match[1] : "sessions.csv";
  }

  // Some iOS versions only accept certain file types in the share sheet, so
  // try the CSV as text/csv first, then as plain text (still named .csv).
  function shareableFile(blob, name) {
    for (const type of ["text/csv", "text/plain"]) {
      const file = new File([blob], name, { type });
      if (navigator.canShare({ files: [file] })) return file;
    }
    return null;
  }

  async function exportCSV(url) {
    if (!navigator.canShare) {
      offerSafari(url);
      return;
    }

    show(paragraph("Preparing file…"));
    let file;
    try {
      const response = await fetch(url);
      if (!response.ok) throw new Error(await response.text());
      file = shareableFile(await response.blob(), filenameFrom(response));
    } catch (err) {
      show(paragraph("Couldn't create the file: " + err.message));
      return;
    }
    if (!file) {
      offerSafari(url);
      return;
    }

    try {
      await navigator.share({ files: [file] });
      show();
    } catch (err) {
      if (err.name === "AbortError") {
        show(); // you closed the share sheet
      } else if (err.name === "NotAllowedError") {
        // Safari only allows sharing straight after a tap; if preparing the
        // file took too long, ask for one more tap.
        show(button(`Save ${file.name}`, () => navigator.share({ files: [file] }).catch(() => {})));
      } else {
        show(paragraph("Couldn't share the file: " + err.message));
      }
    }
  }

  // No share sheet here: copy the download link so it can be opened in Safari.
  function offerSafari(url) {
    const absolute = new URL(url, location.href).href;
    const done = paragraph("");
    show(
      paragraph("The home-screen app can't save files over this connection. Open the download in Safari instead:"),
      button("Copy download link", () => {
        done.textContent = copyText(absolute)
          ? "Link copied. Open Safari, paste it in the address bar and go: the file lands in Downloads."
          : "Couldn't copy automatically. Press and hold the link below to copy it.";
      }),
      done,
      linkText(absolute),
    );
  }

  // navigator.clipboard also needs https, so use the older copy command,
  // which works over http as long as it runs right after a tap.
  function copyText(text) {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    area.setSelectionRange(0, text.length); // iOS needs an explicit range
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch (_) {
      ok = false;
    }
    area.remove();
    return ok;
  }

  // The link as selectable text (not a tappable link, which would get stuck).
  function linkText(text) {
    const code = document.createElement("code");
    code.className = "copy-link";
    code.textContent = text;
    return code;
  }

  // Quick-range links.
  document.querySelectorAll("a[data-export]").forEach((link) => {
    link.addEventListener("click", (event) => {
      event.preventDefault();
      exportCSV(link.href);
    });
  });

  // The From/To form: build the same URL a normal GET submit would.
  const form = document.getElementById("export-form");
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const params = new URLSearchParams(new FormData(form));
    exportCSV(form.action + "?" + params);
  });
})();
