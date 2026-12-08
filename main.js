(function () {
    "use strict";

    const STORAGE_KEYS = {
        links: "new-tab-links",
        layout: "new-tab-layout",
        background: "new-tab-background"
    };

    const ALLOWED_IMAGE_TYPES = [
        "image/jpeg",
        "image/png",
        "image/webp",
        "image/gif",
        "image/bmp"
    ];

    const FALLBACK_ICON_DATA_URI =
        "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='7' fill='%23555'/%3E%3Ctext x='16' y='22' text-anchor='middle' font-size='20' fill='white'%3E%E2%86%97%3C/text%3E%3C/svg%3E";

    const LINK_ELEMENTS_SELECTOR = "#grid-layout .cards a, #panel-layout [data-link-list] a";
    const DRAG_THRESHOLD_PX = 6;
    const FLIP_DURATION_MS = 240;

    // Elementos da UI
    const layoutToggle = document.getElementById("layout-toggle");
    const gridLayout = document.getElementById("grid-layout");
    const panelLayout = document.getElementById("panel-layout");
    const editToggle = document.getElementById("edit-toggle");
    const addLinkButton = document.getElementById("add-link");
    const exportConfigButton = document.getElementById("export-config");
    const importConfigButton = document.getElementById("import-config");
    const configInput = document.getElementById("config-input");
    const cancelEditsButton = document.getElementById("cancel-edits");
    const backgroundToggle = document.getElementById("background-toggle");
    const backgroundResetButton = document.getElementById("background-reset");
    const backgroundInput = document.getElementById("background-input");
    const appStatus = document.getElementById("app-status");
    const editHint = document.getElementById("edit-hint");
    const editSeparators = document.querySelectorAll("[data-edit-only]");

    // Modais
    const linkEditor = document.getElementById("link-editor");
    const linkEditorForm = document.getElementById("link-editor-form");
    const editorTitle = document.getElementById("editor-title");
    const editorUrl = document.getElementById("editor-url");
    const editorGroup = document.getElementById("editor-group");
    const deleteLinkButton = document.getElementById("delete-link");

    const addGroupButton = document.getElementById("add-group");
    const addSidebarGroupButton = document.getElementById("add-sidebar-group");
    const groupEditor = document.getElementById("group-editor");
    const groupEditorForm = document.getElementById("group-editor-form");
    const groupTitleInput = document.getElementById("group-title");
    const groupLocation = document.getElementById("group-location");
    const groupView = document.getElementById("group-view");
    const deleteGroupButton = document.getElementById("delete-group");

    // Snapshot inicial limpo
    const initialSidebarHTML = document.querySelector("#panel-layout aside").innerHTML;

    const linkContainers = [];
    const groupContainers = new Map();
    let groups = [];
    let isEditingLinks = false;
    let selectedLinkId = null;
    let selectedGroupId = null;
    let editSnapshot = null;
    let statusTimer = null;

    // Estado do arraste fluido (Pointer Events + FLIP)
    let activeDrag = null;
    let suppressNextClick = false;

    let linkState = createEmptyLinkState();

    function createEmptyLinkState() {
        return {
            overrides: {},
            removed: [],
            added: [],
            orders: {},
            groups: [],
            removedGroups: [],
            assignments: {}
        };
    }

    function showStatus(message, durationMs = 4000) {
        clearTimeout(statusTimer);
        appStatus.textContent = message;
        appStatus.hidden = !message;
        if (message && durationMs > 0) {
            statusTimer = setTimeout(function () {
                appStatus.hidden = true;
            }, durationMs);
        }
    }

    // --- Relógio sincronizado ---
    function atualizarDataHora() {
        const agora = new Date();
        const hora = agora.toLocaleTimeString("pt-BR", {
            hour: "2-digit",
            minute: "2-digit"
        });
        const data = agora.toLocaleDateString("pt-BR", {
            weekday: "long",
            day: "numeric",
            month: "long"
        });

        document.getElementById("hora").textContent = hora;
        document.getElementById("data").textContent = data;
        document.querySelector(".panel-clock-time").textContent = hora;
        document.querySelector(".panel-clock-date").textContent = data;
    }

    function iniciarRelogio() {
        atualizarDataHora();
        const agora = new Date();
        const msAteProximoMinuto = (60 - agora.getSeconds()) * 1000 - agora.getMilliseconds();
        setTimeout(function () {
            atualizarDataHora();
            setInterval(atualizarDataHora, 60000);
        }, Math.max(0, msAteProximoMinuto));
    }

    // --- Animação FLIP para movimentação suave dos cards ---
    function animateFlip(containers, mutateDom) {
        const uniqueContainers = Array.from(new Set(containers.filter(Boolean)));
        const items = [];
        uniqueContainers.forEach(function (container) {
            getListAnchors(container).forEach(function (anchor) {
                if (!items.includes(anchor)) {
                    items.push(anchor);
                }
            });
        });

        const firstRects = new Map();
        items.forEach(function (item) {
            firstRects.set(item, item.getBoundingClientRect());
        });

        mutateDom();

        items.forEach(function (item) {
            const first = firstRects.get(item);
            if (!first) {
                return;
            }
            const last = item.getBoundingClientRect();
            const dx = first.left - last.left;
            const dy = first.top - last.top;

            if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) {
                return;
            }

            item.style.transition = "none";
            item.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;

            requestAnimationFrame(function () {
                item.style.transition = `transform ${FLIP_DURATION_MS}ms cubic-bezier(0.22, 1, 0.36, 1)`;
                item.style.transform = "";
                const cleanup = function () {
                    item.style.transition = "";
                    item.removeEventListener("transitionend", cleanup);
                };
                item.addEventListener("transitionend", cleanup);
            });
        });
    }

    // --- Sistema de Arraste Fluido (Pointer Events) ---
    function canDropInto(sourceContainer, targetContainer) {
        if (!sourceContainer || !targetContainer) {
            return false;
        }
        return sourceContainer === targetContainer
            || Boolean(sourceContainer.dataset.groupId && targetContainer.dataset.groupId);
    }

    function findTargetContainer(clientX, clientY, sourceContainer) {
        for (let i = 0; i < linkContainers.length; i++) {
            const container = linkContainers[i];
            if (container.offsetParent === null) {
                continue;
            }
            if (!canDropInto(sourceContainer, container)) {
                continue;
            }
            const rect = container.getBoundingClientRect();
            const pad = 16;
            if (
                clientX >= rect.left - pad &&
                clientX <= rect.right + pad &&
                clientY >= rect.top - pad &&
                clientY <= rect.bottom + pad
            ) {
                return container;
            }
        }
        return null;
    }

    function computeInsertionReference(container, draggedAnchor, clientX, clientY) {
        const siblings = getListAnchors(container).filter(function (a) {
            return a !== draggedAnchor;
        });

        if (siblings.length === 0) {
            return null;
        }

        let closest = null;
        let minDistance = Infinity;

        siblings.forEach(function (anchor) {
            const rect = anchor.getBoundingClientRect();
            const cx = rect.left + rect.width / 2;
            const cy = rect.top + rect.height / 2;
            const dist = Math.hypot(clientX - cx, clientY - cy);
            if (dist < minDistance) {
                minDistance = dist;
                closest = anchor;
            }
        });

        if (!closest) {
            return null;
        }

        const bounds = closest.getBoundingClientRect();
        const isVerticalList =
            (container.classList.contains("vertical-links") && container.dataset.view !== "icons")
            || (container.matches("#panel-layout aside") && container.dataset.view !== "icons");

        const insertAfter = isVerticalList
            ? clientY > bounds.top + bounds.height / 2
            : clientY > bounds.bottom - bounds.height * 0.25
                || (clientY >= bounds.top - bounds.height * 0.25
                    && clientX > bounds.left + bounds.width / 2);

        return insertAfter ? closest.nextElementSibling : closest;
    }

    function startFluidDrag(anchor, event) {
        const rect = anchor.getBoundingClientRect();
        const clone = anchor.cloneNode(true);
        clone.classList.add("drag-floating-clone");
        clone.removeAttribute("href");
        clone.style.width = `${rect.width}px`;
        clone.style.height = `${rect.height}px`;
        clone.style.transform = `translate3d(${rect.left}px, ${rect.top}px, 0)`;

        document.body.appendChild(clone);
        document.body.classList.add("is-dragging-link");
        anchor.classList.add("drag-slot-placeholder");

        activeDrag.started = true;
        activeDrag.clone = clone;
        activeDrag.offsetX = event.clientX - rect.left;
        activeDrag.offsetY = event.clientY - rect.top;
        activeDrag.currentContainer = anchor.parentElement;
    }

    function updateFluidDrag(event) {
        if (!activeDrag) {
            return;
        }

        if (!activeDrag.started) {
            const moved = Math.hypot(
                event.clientX - activeDrag.startX,
                event.clientY - activeDrag.startY
            );
            if (moved < DRAG_THRESHOLD_PX) {
                return;
            }
            startFluidDrag(activeDrag.anchor, event);
        }

        const x = event.clientX - activeDrag.offsetX;
        const y = event.clientY - activeDrag.offsetY;
        activeDrag.clone.style.transform = `translate3d(${x}px, ${y}px, 0)`;

        const targetContainer = findTargetContainer(
            event.clientX,
            event.clientY,
            activeDrag.originContainer
        );

        linkContainers.forEach(function (c) {
            c.classList.toggle("drop-target-hover", c === targetContainer && c !== activeDrag.originContainer);
        });

        if (!targetContainer) {
            return;
        }

        const previousContainer = activeDrag.anchor.parentElement;
        const referenceNode = computeInsertionReference(
            targetContainer,
            activeDrag.anchor,
            event.clientX,
            event.clientY
        );

        const alreadyInPlace =
            previousContainer === targetContainer &&
            activeDrag.anchor.nextElementSibling === referenceNode;

        if (!alreadyInPlace) {
            animateFlip([previousContainer, targetContainer], function () {
                targetContainer.insertBefore(activeDrag.anchor, referenceNode);
            });
            activeDrag.currentContainer = targetContainer;
        }
    }

    function finishFluidDrag(cancelled) {
        if (!activeDrag) {
            return;
        }

        const drag = activeDrag;
        activeDrag = null;

        linkContainers.forEach(function (c) {
            c.classList.remove("drop-target-hover");
        });
        document.body.classList.remove("is-dragging-link");

        if (!drag.started) {
            return;
        }

        suppressNextClick = true;
        setTimeout(function () {
            suppressNextClick = false;
        }, 60);

        if (cancelled) {
            animateFlip([drag.anchor.parentElement, drag.originContainer], function () {
                drag.originContainer.insertBefore(drag.anchor, drag.originNextSibling);
            });
            drag.anchor.classList.remove("drag-slot-placeholder");
            if (drag.clone) {
                drag.clone.remove();
            }
            return;
        }

        const finalRect = drag.anchor.getBoundingClientRect();
        const clone = drag.clone;

        clone.style.transition = "transform 0.2s cubic-bezier(0.22, 1, 0.36, 1)";
        clone.style.transform = `translate3d(${finalRect.left}px, ${finalRect.top}px, 0)`;
        const cloneCard = clone.querySelector(".card");
        if (cloneCard) {
            cloneCard.style.transform = "scale(1) rotate(0deg)";
        }

        setTimeout(function () {
            drag.anchor.classList.remove("drag-slot-placeholder");
            clone.remove();
        }, 200);

        const finalContainer = drag.anchor.parentElement;
        if (finalContainer !== drag.originContainer) {
            linkState.assignments[drag.anchor.dataset.linkId] = finalContainer.dataset.groupId;
            saveLinkOrder(drag.originContainer);
        }
        saveLinkOrder(finalContainer);
    }

    window.addEventListener("pointermove", updateFluidDrag);
    window.addEventListener("pointerup", function () {
        finishFluidDrag(false);
    });
    window.addEventListener("pointercancel", function () {
        finishFluidDrag(true);
    });
    window.addEventListener("keydown", function (event) {
        if (event.key === "Escape" && activeDrag && activeDrag.started) {
            event.preventDefault();
            finishFluidDrag(true);
        }
    });

    function registerLinkContainer(container) {
        if (!linkContainers.includes(container)) {
            linkContainers.push(container);
        }
    }

    // --- Alternância de Layout ---
    function applyStaggerIndices(root) {
        root.querySelectorAll(".cards > a, aside > a").forEach(function (anchor, index) {
            anchor.style.setProperty("--stagger-i", Math.min(index, 18));
        });
    }

    function setLayout(layout, persist = true) {
        const showPanel = layout === "panel";
        const activeLayout = showPanel ? panelLayout : gridLayout;

        document.body.classList.toggle("panel-mode", showPanel);
        applyStaggerIndices(activeLayout);

        activeLayout.classList.remove("layout-enter");
        void activeLayout.offsetWidth;
        activeLayout.classList.add("layout-enter");

        gridLayout.hidden = showPanel;
        panelLayout.hidden = !showPanel;
        layoutToggle.setAttribute("aria-pressed", String(showPanel));
        layoutToggle.setAttribute(
            "aria-label",
            showPanel ? "Alternar para o layout em grade" : "Alternar para o layout em painel"
        );
        layoutToggle.querySelector("span").textContent = showPanel ? "Layout: painel" : "Layout: grade";

        if (persist) {
            try {
                localStorage.setItem(STORAGE_KEYS.layout, showPanel ? "panel" : "grid");
            } catch (error) {
                console.warn("Não foi possível salvar a preferência de layout.", error);
            }
        }
    }

    layoutToggle.addEventListener("click", function () {
        setLayout(panelLayout.hidden ? "panel" : "grid");
    });

    // --- Persistência ---
    function saveLinkState() {
        try {
            localStorage.setItem(STORAGE_KEYS.links, JSON.stringify(linkState));
        } catch (error) {
            console.warn("Não foi possível salvar as alterações dos links.", error);
            showStatus("Não foi possível salvar as alterações no navegador.");
        }
    }

    function saveGroups() {
        linkState.groups = groups.map(function (group) {
            return {
                id: group.id,
                title: group.title,
                location: group.location,
                view: group.view
            };
        });
        saveLinkState();
    }

    // --- Grupos ---
    function refreshEditorGroups(selectedId) {
        editorGroup.replaceChildren();
        const noGroupOption = document.createElement("option");
        noGroupOption.value = "";
        noGroupOption.textContent = "Não incluir no layout painel";
        editorGroup.appendChild(noGroupOption);

        groups.forEach(function (group) {
            const option = document.createElement("option");
            option.value = group.id;
            option.textContent = group.title;
            editorGroup.appendChild(option);
        });
        editorGroup.value = selectedId || "";
    }

    function createSvgIcon(paths) {
        const ns = "http://www.w3.org/2000/svg";
        const icon = document.createElementNS(ns, "svg");
        icon.setAttribute("viewBox", "0 0 24 24");
        icon.setAttribute("aria-hidden", "true");
        icon.setAttribute("focusable", "false");

        paths.forEach(function (d) {
            const path = document.createElementNS(ns, "path");
            path.setAttribute("d", d);
            icon.appendChild(path);
        });
        return icon;
    }

    function createGroupElements(group) {
        if (groupContainers.has(group.id)) {
            const section = group.id === "useful-links"
                ? document.querySelector("#panel-layout aside")
                : groupContainers.get(group.id).closest(".link-group");

            section.querySelector("[data-group-title]").textContent = group.title;
            section.querySelector("[data-edit-group]")
                .setAttribute("aria-label", "Editar título " + group.title);
            const addToGroupBtn = section.querySelector("[data-add-to-group]");
            if (addToGroupBtn) {
                addToGroupBtn.setAttribute("aria-label", "Adicionar link em " + group.title);
            }

            const container = groupContainers.get(group.id);
            container.dataset.view = group.view === "icons" ? "icons" : "list";

            if (group.id.startsWith("group-")) {
                const destination = group.location === "sidebar"
                    ? document.querySelector("#panel-layout aside")
                    : document.getElementById("extra-groups");
                destination.appendChild(section);
                section.classList.toggle("sidebar-group", group.location === "sidebar");
                container.classList.toggle("vertical-links", group.location === "sidebar");
            }
            return;
        }

        let heading;
        let container;
        let section;

        if (group.id === "useful-links") {
            section = document.querySelector("#panel-layout aside");
            section.hidden = false;
            heading = section.querySelector("[data-group-title]");
            container = section;
        } else {
            section = document.createElement("section");
            section.className = "link-group";
            if (group.location === "sidebar") {
                section.classList.add("sidebar-group");
            }
            section.dataset.groupId = group.id;

            const titleRow = document.createElement("div");
            titleRow.className = "group-heading";

            heading = document.createElement("h1");
            heading.dataset.groupTitle = "";

            const actions = document.createElement("div");
            actions.className = "group-heading-actions";

            const addLinkToGroupBtn = document.createElement("button");
            addLinkToGroupBtn.className = "glass pill group-icon-btn";
            addLinkToGroupBtn.type = "button";
            addLinkToGroupBtn.dataset.addToGroup = group.id;
            addLinkToGroupBtn.setAttribute("aria-label", "Adicionar link em " + group.title);
            addLinkToGroupBtn.appendChild(createSvgIcon(["M12 5v14M5 12h14"]));
            addLinkToGroupBtn.hidden = !isEditingLinks;

            const editButton = document.createElement("button");
            editButton.className = "glass pill group-icon-btn group-title-edit";
            editButton.type = "button";
            editButton.dataset.editGroup = group.id;
            editButton.setAttribute("aria-label", "Editar título " + group.title);
            editButton.appendChild(createSvgIcon(["M12 20h9", "M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4Z"]));
            editButton.hidden = !isEditingLinks;

            actions.append(addLinkToGroupBtn, editButton);
            titleRow.append(heading, actions);

            container = document.createElement("div");
            container.className = "cards horizontal group-links";
            container.dataset.emptyText = "Sem links neste grupo";
            container.classList.toggle("vertical-links", group.location === "sidebar");

            section.append(titleRow, container);

            const destination = group.location === "sidebar"
                ? document.querySelector("#panel-layout aside")
                : document.getElementById("extra-groups");
            destination.appendChild(section);
        }

        heading.textContent = group.title;
        if (group.id !== "useful-links") {
            section.dataset.groupId = group.id;
        }
        container.dataset.groupId = group.id;
        container.dataset.linkList = group.id;
        container.dataset.view = group.view === "icons" ? "icons" : "list";
        groupContainers.set(group.id, container);
        registerLinkContainer(container);
    }

    function updatePanelDividerVisibility() {
        const aside = document.querySelector("#panel-layout aside");
        const divider = document.querySelector("#panel-layout .layout-divider");
        if (aside && divider) {
            divider.hidden = aside.hidden;
        }
    }

    function prepareGroups() {
        const defaults = [
            { id: "useful-links", title: "Links úteis", location: "sidebar", view: "list" }
        ];
        const savedGroups = Array.isArray(linkState.groups) ? linkState.groups : [];
        const removedDefaults = Array.isArray(linkState.removedGroups) ? linkState.removedGroups : [];

        groups = [];

        defaults.forEach(function (defaultGroup) {
            if (removedDefaults.includes(defaultGroup.id)) {
                if (defaultGroup.id === "useful-links") {
                    const aside = document.querySelector("#panel-layout aside");
                    aside.querySelectorAll(":scope > a").forEach(function (a) { a.remove(); });
                    aside.hidden = true;
                }
                return;
            }

            const savedGroup = savedGroups.find(function (g) {
                return g && g.id === defaultGroup.id;
            });
            groups.push(
                savedGroup && typeof savedGroup.title === "string"
                    ? {
                        id: defaultGroup.id,
                        title: savedGroup.title,
                        location: defaultGroup.location,
                        view: savedGroup.view === "icons" ? "icons" : "list"
                    }
                    : defaultGroup
            );
        });

        savedGroups.forEach(function (group) {
            if (group
                && typeof group.id === "string"
                && typeof group.title === "string"
                && group.id.startsWith("group-")
                && !groups.some(function (item) { return item.id === group.id; })) {
                groups.push({
                    id: group.id,
                    title: group.title,
                    location: group.location === "sidebar" ? "sidebar" : "main",
                    view: group.view === "icons" ? "icons" : "list"
                });
            }
        });

        if (linkState.orders["useful-links"] === undefined && Array.isArray(linkState.orders.sidebar)) {
            linkState.orders["useful-links"] = linkState.orders.sidebar;
        }

        groups.forEach(createGroupElements);
        updatePanelDividerVisibility();
        refreshEditorGroups();
    }

    // --- Links ---
    function syncPanelAssignment(id, groupId, link) {
        const panelAnchors = Array.from(document.querySelectorAll("#panel-layout [data-link-list] a"))
            .filter(function (anchor) { return anchor.dataset.linkId === id; });

        if (!groupId || !groupContainers.has(groupId)) {
            panelAnchors.forEach(function (anchor) { anchor.remove(); });
            delete linkState.assignments[id];
            return;
        }

        linkState.assignments[id] = groupId;
        let panelAnchor = panelAnchors.shift();
        if (!panelAnchor) {
            panelAnchor = createLinkElement({ id: id, title: link.title, url: link.url });
        }
        panelAnchors.forEach(function (anchor) { anchor.remove(); });
        groupContainers.get(groupId).appendChild(panelAnchor);
    }

    function getListAnchors(container) {
        return Array.from(container.children).filter(function (child) {
            return child.matches("a");
        });
    }

    function saveLinkOrder(container) {
        linkState.orders[container.dataset.linkList] = getListAnchors(container)
            .map(function (anchor) { return anchor.dataset.linkId; });
        saveLinkState();
    }

    function applySavedLinkOrders() {
        linkContainers.forEach(function (container) {
            const savedOrder = linkState.orders[container.dataset.linkList];
            if (!Array.isArray(savedOrder)) {
                return;
            }
            const anchors = getListAnchors(container);
            const anchorsById = new Map(anchors.map(function (anchor) {
                return [anchor.dataset.linkId, anchor];
            }));
            const orderedAnchors = [];

            savedOrder.forEach(function (id) {
                if (anchorsById.has(id)) {
                    orderedAnchors.push(anchorsById.get(id));
                    anchorsById.delete(id);
                }
            });
            anchors.forEach(function (anchor) {
                if (anchorsById.has(anchor.dataset.linkId)) {
                    orderedAnchors.push(anchor);
                    anchorsById.delete(anchor.dataset.linkId);
                }
            });
            orderedAnchors.forEach(function (anchor) {
                container.appendChild(anchor);
            });
        });
    }

    function getAutomaticIcon(url) {
        const origin = new URL(url).origin;
        return "https://www.google.com/s2/favicons?domain_url="
            + encodeURIComponent(origin) + "&sz=64";
    }

    function updateLink(anchor, id, link) {
        anchor.dataset.linkId = id;
        anchor.href = link.url;
        anchor.rel = "noopener noreferrer";
        anchor.draggable = false;

        const title = anchor.querySelector(".card p");
        const image = anchor.querySelector(".card img");
        if (title) {
            title.textContent = link.title;
        }
        if (image) {
            image.src = getAutomaticIcon(link.url);
            image.alt = "";
            image.loading = "lazy";
            image.draggable = false;
            image.onerror = function () {
                image.onerror = null;
                image.src = FALLBACK_ICON_DATA_URI;
            };
        }
    }

    function createLinkElement(link) {
        const anchor = document.createElement("a");
        const card = document.createElement("div");
        const image = document.createElement("img");
        const title = document.createElement("p");

        card.className = "card center glass";
        image.alt = "";
        title.textContent = link.title;

        card.append(image, title);
        anchor.appendChild(card);
        updateLink(anchor, link.id, link);
        bindLinkEditor(anchor);
        return anchor;
    }

    function appendAddedLink(link, groupId) {
        document.querySelector("#grid-layout .cards").appendChild(createLinkElement(link));
        if (groupId && groupContainers.has(groupId)) {
            groupContainers.get(groupId).appendChild(createLinkElement(link));
            linkState.assignments[link.id] = groupId;
        }
    }

    function bindLinkEditor(anchor) {
        anchor.draggable = false;

        anchor.addEventListener("dragstart", function (event) {
            event.preventDefault();
        });

        anchor.addEventListener("pointerdown", function (event) {
            if (!isEditingLinks || event.button !== 0) {
                return;
            }
            event.preventDefault();
            activeDrag = {
                anchor: anchor,
                originContainer: anchor.parentElement,
                originNextSibling: anchor.nextElementSibling,
                currentContainer: anchor.parentElement,
                startX: event.clientX,
                startY: event.clientY,
                offsetX: 0,
                offsetY: 0,
                clone: null,
                started: false
            };
        });

        anchor.addEventListener("click", function (event) {
            if (suppressNextClick) {
                event.preventDefault();
                return;
            }
            if (!isEditingLinks) {
                return;
            }
            event.preventDefault();
            openLinkEditor(anchor.dataset.linkId);
        });
    }

    function openLinkEditor(id) {
        selectedLinkId = id;
        const anchor = Array.from(document.querySelectorAll(LINK_ELEMENTS_SELECTOR))
            .find(function (item) { return item.dataset.linkId === id; });
        if (!anchor) {
            return;
        }
        editorTitle.value = anchor.querySelector(".card p").textContent;
        editorUrl.value = anchor.href;
        const group = anchor.closest("#panel-layout [data-group-id]");
        editorGroup.value = group ? group.dataset.groupId : (linkState.assignments[id] || "");
        document.getElementById("editor-heading").textContent = "Editar link";
        deleteLinkButton.hidden = false;
        linkEditor.showModal();
        editorTitle.focus();
    }

    function openNewLinkEditor(targetGroupId) {
        selectedLinkId = null;
        linkEditorForm.reset();
        const defaultGroupId = typeof targetGroupId === "string"
            ? targetGroupId
            : (groups.length > 0 ? groups[0].id : "");
        refreshEditorGroups(defaultGroupId);
        document.getElementById("editor-heading").textContent = "Adicionar link";
        deleteLinkButton.hidden = true;
        linkEditor.showModal();
        editorTitle.focus();
    }

    // --- Modo de Edição e Snapshot ---
    function setEditingLinks(enabled) {
        if (enabled && !isEditingLinks) {
            try {
                editSnapshot = {
                    links: localStorage.getItem(STORAGE_KEYS.links),
                    layout: localStorage.getItem(STORAGE_KEYS.layout),
                    background: localStorage.getItem(STORAGE_KEYS.background)
                };
            } catch (error) {
                editSnapshot = null;
                console.warn("Não foi possível preparar o cancelamento da edição.", error);
                showStatus("Não foi possível salvar um ponto de restauração para esta edição.");
                return;
            }
        } else if (!enabled) {
            finishFluidDrag(true);
            editSnapshot = null;
        }

        isEditingLinks = enabled;
        document.body.classList.toggle("editing-links", enabled);
        editToggle.setAttribute("aria-pressed", String(enabled));
        editToggle.querySelector("span").textContent = enabled ? "Concluir" : "Personalizar";
        editToggle.setAttribute(
            "aria-label",
            enabled ? "Concluir personalização" : "Personalizar página"
        );

        addLinkButton.hidden = !enabled;
        layoutToggle.hidden = !enabled;
        backgroundToggle.hidden = !enabled;
        backgroundResetButton.hidden = !enabled || !hasCustomBackground();
        exportConfigButton.hidden = !enabled;
        importConfigButton.hidden = !enabled;
        cancelEditsButton.hidden = !enabled;
        editHint.hidden = !enabled;
        addGroupButton.hidden = !enabled;
        addSidebarGroupButton.hidden = !enabled;

        editSeparators.forEach(function (sep) {
            sep.hidden = !enabled;
        });

        document.querySelectorAll(".group-icon-btn").forEach(function (button) {
            button.hidden = !enabled;
        });
    }

    function restoreBaseMarkup() {
        document.getElementById("extra-groups").replaceChildren();
        groupContainers.clear();
        linkContainers.length = 0;

        document.querySelector("#grid-layout .cards").replaceChildren();
        const aside = document.querySelector("#panel-layout aside");
        aside.innerHTML = initialSidebarHTML;
        aside.hidden = false;
    }

    editToggle.addEventListener("click", function () {
        setEditingLinks(!isEditingLinks);
    });

    cancelEditsButton.addEventListener("click", function () {
        if (!editSnapshot) {
            showStatus("Não foi possível descartar as alterações desta edição.");
            return;
        }

        const snapshot = editSnapshot;
        try {
            const values = {
                [STORAGE_KEYS.links]: snapshot.links,
                [STORAGE_KEYS.layout]: snapshot.layout,
                [STORAGE_KEYS.background]: snapshot.background
            };
            Object.keys(values).forEach(function (key) {
                if (values[key] === null) {
                    localStorage.removeItem(key);
                } else {
                    localStorage.setItem(key, values[key]);
                }
            });

            setEditingLinks(false);
            restoreBaseMarkup();
            initializeAppState();
            showStatus("Alterações descartadas.");
        } catch (error) {
            console.warn("Não foi possível descartar as alterações.", error);
            showStatus("Falha ao descartar as alterações. Tente recarregar a página.");
        }
    });

    addLinkButton.addEventListener("click", function () {
        openNewLinkEditor();
    });
    document.getElementById("cancel-edit").addEventListener("click", function () {
        linkEditor.close();
    });

    // --- Exportar e Importar Arquivo de Configuração ---
    function exportConfigurationFile() {
        try {
            const payload = {
                version: 1,
                exportedAt: new Date().toISOString(),
                layout: panelLayout.hidden ? "grid" : "panel",
                links: linkState,
                background: localStorage.getItem(STORAGE_KEYS.background) || null
            };

            const json = JSON.stringify(payload, null, 2);
            const blob = new Blob([json], { type: "application/json" });
            const url = URL.createObjectURL(blob);

            const anchor = document.createElement("a");
            const dateStamp = new Date().toISOString().slice(0, 10);
            anchor.href = url;
            anchor.download = `nova-guia-config-${dateStamp}.json`;
            document.body.appendChild(anchor);
            anchor.click();
            anchor.remove();

            setTimeout(function () {
                URL.revokeObjectURL(url);
            }, 1000);

            showStatus("Arquivo de configuração exportado.");
        } catch (error) {
            console.warn("Erro ao exportar configuração:", error);
            showStatus("Não foi possível gerar o arquivo de configuração.");
        }
    }

    exportConfigButton.addEventListener("click", exportConfigurationFile);

    importConfigButton.addEventListener("click", function () {
        configInput.click();
    });

    configInput.addEventListener("change", function () {
        const file = configInput.files[0];
        configInput.value = "";
        if (!file) {
            return;
        }

        const reader = new FileReader();
        reader.onerror = function () {
            showStatus("Não foi possível ler o arquivo selecionado.");
        };
        reader.onload = function () {
            try {
                const parsed = JSON.parse(String(reader.result || ""));
                if (!parsed || typeof parsed !== "object" || !parsed.links || typeof parsed.links !== "object") {
                    throw new Error("Estrutura de configuração inválida.");
                }

                localStorage.setItem(STORAGE_KEYS.links, JSON.stringify(parsed.links));

                if (parsed.layout === "panel" || parsed.layout === "grid") {
                    localStorage.setItem(STORAGE_KEYS.layout, parsed.layout);
                }

                if (typeof parsed.background === "string" && parsed.background.startsWith("data:image/")) {
                    localStorage.setItem(STORAGE_KEYS.background, parsed.background);
                } else if (parsed.background === null) {
                    localStorage.removeItem(STORAGE_KEYS.background);
                }

                restoreBaseMarkup();
                initializeAppState();
                if (isEditingLinks) {
                    backgroundResetButton.hidden = !hasCustomBackground();
                    document.querySelectorAll(".group-icon-btn").forEach(function (button) {
                        button.hidden = false;
                    });
                }
                showStatus("Configuração importada com sucesso.");
            } catch (error) {
                console.warn("Erro ao importar configuração:", error);
                showStatus("Arquivo de configuração inválido ou corrompido.");
            }
        };
        reader.readAsText(file);
    });

    // --- Papel de Parede ---
    function hasCustomBackground() {
        try {
            return Boolean(localStorage.getItem(STORAGE_KEYS.background));
        } catch (error) {
            return false;
        }
    }

    function applySavedBackground() {
        try {
            const savedBackground = localStorage.getItem(STORAGE_KEYS.background);
            if (savedBackground) {
                if (!/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(savedBackground)) {
                    throw new Error("Formato de imagem de fundo salvo inválido.");
                }
                document.body.style.backgroundImage = `url("${savedBackground}")`;
                backgroundResetButton.hidden = !isEditingLinks;
            } else {
                document.body.style.backgroundImage = "";
                backgroundResetButton.hidden = true;
            }
        } catch (error) {
            console.warn("Não foi possível carregar a imagem de fundo salva.", error);
            document.body.style.backgroundImage = "";
            backgroundResetButton.hidden = true;
            showStatus("Não foi possível carregar a imagem de fundo salva.");
        }
    }

    backgroundToggle.addEventListener("click", function () {
        backgroundInput.click();
    });

    backgroundResetButton.addEventListener("click", function () {
        try {
            localStorage.removeItem(STORAGE_KEYS.background);
            document.body.style.backgroundImage = "";
            backgroundResetButton.hidden = true;
            showStatus("Imagem de fundo padrão restaurada.");
        } catch (error) {
            console.warn("Não foi possível remover a imagem de fundo.", error);
        }
    });

    backgroundInput.addEventListener("change", function () {
        const file = backgroundInput.files[0];
        backgroundInput.value = "";
        if (!file) {
            return;
        }
        if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
            showStatus("Escolha uma imagem JPEG, PNG, WebP, GIF ou BMP.");
            return;
        }

        const reader = new FileReader();
        reader.onerror = function () {
            showStatus("Não foi possível ler o arquivo de imagem.");
        };
        reader.onload = function () {
            const image = new Image();
            image.onerror = function () {
                showStatus("O arquivo selecionado não pôde ser aberto como imagem.");
            };
            image.onload = function () {
                const scale = Math.min(1, 1920 / image.width, 1200 / image.height);
                const canvas = document.createElement("canvas");
                canvas.width = Math.round(image.width * scale);
                canvas.height = Math.round(image.height * scale);

                const context = canvas.getContext("2d");
                if (!context) {
                    showStatus("Não foi possível processar a imagem.");
                    return;
                }

                context.drawImage(image, 0, 0, canvas.width, canvas.height);
                const background = canvas.toDataURL("image/jpeg", 0.82);

                try {
                    localStorage.setItem(STORAGE_KEYS.background, background);
                    document.body.style.backgroundImage = `url("${background}")`;
                    backgroundResetButton.hidden = !isEditingLinks;
                    showStatus("Imagem de fundo atualizada.");
                } catch (error) {
                    console.warn("Não foi possível salvar a imagem de fundo.", error);
                    showStatus("A imagem excede o espaço disponível no armazenamento do navegador.");
                }
            };
            image.src = reader.result;
        };
        reader.readAsDataURL(file);
    });

    // --- Formulário de Link ---
    editorUrl.addEventListener("input", function () {
        editorUrl.setCustomValidity("");
    });

    linkEditorForm.addEventListener("submit", function (event) {
        event.preventDefault();
        const title = editorTitle.value.trim();
        const url = editorUrl.value.trim();
        let parsedUrl;

        try {
            parsedUrl = new URL(url);
        } catch (error) {
            editorUrl.setCustomValidity("Informe um endereço URL válido.");
            editorUrl.reportValidity();
            return;
        }

        if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
            editorUrl.setCustomValidity("Use um endereço iniciado por http:// ou https://.");
            editorUrl.reportValidity();
            return;
        }

        editorUrl.setCustomValidity("");
        const link = { title: title, url: parsedUrl.href };
        const groupId = editorGroup.value;

        if (selectedLinkId === null) {
            link.id = "custom-" + Date.now() + "-" + Math.random().toString(36).slice(2, 8);
            linkState.added.push(link);
            appendAddedLink(link, groupId);
        } else {
            linkState.overrides[selectedLinkId] = link;
            document.querySelectorAll(LINK_ELEMENTS_SELECTOR).forEach(function (anchor) {
                if (anchor.dataset.linkId === selectedLinkId) {
                    updateLink(anchor, selectedLinkId, link);
                }
            });
            syncPanelAssignment(selectedLinkId, groupId, link);
        }

        saveLinkState();
        linkEditor.close();
    });

    deleteLinkButton.addEventListener("click", function () {
        if (selectedLinkId === null) {
            return;
        }
        document.querySelectorAll(LINK_ELEMENTS_SELECTOR).forEach(function (anchor) {
            if (anchor.dataset.linkId === selectedLinkId) {
                anchor.remove();
            }
        });
        linkState.removed.push(selectedLinkId);
        delete linkState.overrides[selectedLinkId];
        linkState.added = linkState.added.filter(function (link) {
            return link.id !== selectedLinkId;
        });
        delete linkState.assignments[selectedLinkId];
        saveLinkState();
        linkEditor.close();
    });

    // --- Formulário de Grupo ---
    function openGroupEditor(id, defaultLocation = "main") {
        selectedGroupId = id || null;
        const group = groups.find(function (item) { return item.id === selectedGroupId; });
        const isEditingExisting = Boolean(group);
        const isCustomGroup = Boolean(group && group.id.startsWith("group-"));

        document.getElementById("group-editor-heading").textContent = group ? "Editar grupo" : "Adicionar grupo";
        groupTitleInput.value = group ? group.title : "";
        groupLocation.value = group ? group.location : defaultLocation;
        groupLocation.disabled = Boolean(group && !isCustomGroup);
        groupView.value = group ? group.view : "list";
        deleteGroupButton.hidden = !isEditingExisting;

        groupEditor.showModal();
        groupTitleInput.focus();
    }

    addGroupButton.addEventListener("click", function () {
        openGroupEditor(null, "main");
    });

    addSidebarGroupButton.addEventListener("click", function () {
        openGroupEditor(null, "sidebar");
    });

    document.getElementById("cancel-group-edit").addEventListener("click", function () {
        groupEditor.close();
    });

    document.addEventListener("click", function (event) {
        const editButton = event.target.closest("[data-edit-group]");
        if (editButton) {
            openGroupEditor(editButton.dataset.editGroup);
            return;
        }

        const addToGroupButton = event.target.closest("[data-add-to-group]");
        if (addToGroupButton) {
            openNewLinkEditor(addToGroupButton.dataset.addToGroup);
        }
    });

    deleteGroupButton.addEventListener("click", function () {
        if (!selectedGroupId) {
            return;
        }

        const container = groupContainers.get(selectedGroupId);
        if (container) {
            getListAnchors(container).forEach(function (anchor) {
                delete linkState.assignments[anchor.dataset.linkId];
                anchor.remove();
            });

            if (selectedGroupId === "useful-links") {
                container.hidden = true;
            } else {
                const section = container.closest(".link-group");
                if (section) {
                    section.remove();
                }
            }

            groupContainers.delete(selectedGroupId);
            const idx = linkContainers.indexOf(container);
            if (idx !== -1) {
                linkContainers.splice(idx, 1);
            }
        }

        if (!selectedGroupId.startsWith("group-")) {
            if (!Array.isArray(linkState.removedGroups)) {
                linkState.removedGroups = [];
            }
            if (!linkState.removedGroups.includes(selectedGroupId)) {
                linkState.removedGroups.push(selectedGroupId);
            }
        }

        delete linkState.orders[selectedGroupId];
        groups = groups.filter(function (g) { return g.id !== selectedGroupId; });
        updatePanelDividerVisibility();
        saveGroups();
        refreshEditorGroups();
        groupEditor.close();
        showStatus("Grupo excluído.");
    });

    groupEditorForm.addEventListener("submit", function (event) {
        event.preventDefault();
        const title = groupTitleInput.value.trim();
        if (!title) {
            groupTitleInput.setCustomValidity("Informe um nome para o grupo.");
            groupTitleInput.reportValidity();
            return;
        }

        groupTitleInput.setCustomValidity("");
        let group = groups.find(function (item) { return item.id === selectedGroupId; });

        if (!group) {
            group = {
                id: "group-" + Date.now() + "-" + Math.random().toString(36).slice(2, 8),
                title: title,
                location: groupLocation.value,
                view: groupView.value
            };
            groups.push(group);
        } else {
            group.title = title;
            if (group.id.startsWith("group-")) {
                group.location = groupLocation.value;
            }
            group.view = groupView.value;
        }

        createGroupElements(group);
        saveGroups();
        refreshEditorGroups(editorGroup.value);
        groupEditor.close();
    });

    // --- Inicialização ---
    function loadLinkState() {
        linkState = createEmptyLinkState();

        try {
            const saved = JSON.parse(localStorage.getItem(STORAGE_KEYS.links) || "null");
            if (saved && typeof saved === "object") {
                linkState.overrides = saved.overrides && typeof saved.overrides === "object"
                    ? saved.overrides : {};
                linkState.removed = Array.isArray(saved.removed) ? saved.removed : [];
                linkState.added = Array.isArray(saved.added) ? saved.added : [];
                linkState.orders = saved.orders && typeof saved.orders === "object"
                    ? saved.orders : {};
                linkState.groups = Array.isArray(saved.groups) ? saved.groups : [];
                linkState.removedGroups = Array.isArray(saved.removedGroups) ? saved.removedGroups : [];
                linkState.assignments = saved.assignments && typeof saved.assignments === "object"
                    ? saved.assignments : {};
            }
        } catch (error) {
            console.warn("Não foi possível carregar os links salvos.", error);
        }
    }

    function initializeAppState() {
        loadLinkState();
        prepareGroups();
        registerLinkContainer(document.querySelector("#grid-layout .cards"));
        applySavedBackground();

        linkState.added.forEach(function (link) {
            if (!linkState.removed.includes(link.id)) {
                const savedLink = linkState.overrides[link.id] || link;
                appendAddedLink(
                    { id: link.id, title: savedLink.title, url: savedLink.url },
                    linkState.assignments[link.id]
                );
            }
        });

        applySavedLinkOrders();

        let savedLayout = "grid";
        try {
            savedLayout = localStorage.getItem(STORAGE_KEYS.layout) || "grid";
        } catch (error) {
            console.warn("Não foi possível carregar a preferência de layout.", error);
        }
        setLayout(savedLayout, false);
    }

    initializeAppState();
    iniciarRelogio();
})();