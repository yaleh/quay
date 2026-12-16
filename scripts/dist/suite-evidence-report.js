#!/usr/bin/env node
import { createRequire } from "node:module"; const require = createRequire(import.meta.url);
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __require = /* @__PURE__ */ ((x) => typeof require !== "undefined" ? require : typeof Proxy !== "undefined" ? new Proxy(x, {
  get: (a, b) => (typeof require !== "undefined" ? require : a)[b]
}) : x)(function(x) {
  if (typeof require !== "undefined") return require.apply(this, arguments);
  throw Error('Dynamic require of "' + x + '" is not supported');
});
var __esm = (fn, res, err) => function __init() {
  if (err) throw err[0];
  try {
    return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
  } catch (e) {
    throw err = [e], e;
  }
};
var __commonJS = (cb, mod) => function __require2() {
  try {
    return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
  } catch (e) {
    throw mod = 0, e;
  }
};
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));

// node_modules/yaml/dist/nodes/identity.js
var require_identity = __commonJS({
  "node_modules/yaml/dist/nodes/identity.js"(exports) {
    "use strict";
    var ALIAS = /* @__PURE__ */ Symbol.for("yaml.alias");
    var DOC = /* @__PURE__ */ Symbol.for("yaml.document");
    var MAP = /* @__PURE__ */ Symbol.for("yaml.map");
    var PAIR = /* @__PURE__ */ Symbol.for("yaml.pair");
    var SCALAR = /* @__PURE__ */ Symbol.for("yaml.scalar");
    var SEQ = /* @__PURE__ */ Symbol.for("yaml.seq");
    var NODE_TYPE = /* @__PURE__ */ Symbol.for("yaml.node.type");
    var isAlias = (node) => !!node && typeof node === "object" && node[NODE_TYPE] === ALIAS;
    var isDocument = (node) => !!node && typeof node === "object" && node[NODE_TYPE] === DOC;
    var isMap = (node) => !!node && typeof node === "object" && node[NODE_TYPE] === MAP;
    var isPair = (node) => !!node && typeof node === "object" && node[NODE_TYPE] === PAIR;
    var isScalar = (node) => !!node && typeof node === "object" && node[NODE_TYPE] === SCALAR;
    var isSeq = (node) => !!node && typeof node === "object" && node[NODE_TYPE] === SEQ;
    function isCollection(node) {
      if (node && typeof node === "object")
        switch (node[NODE_TYPE]) {
          case MAP:
          case SEQ:
            return true;
        }
      return false;
    }
    function isNode(node) {
      if (node && typeof node === "object")
        switch (node[NODE_TYPE]) {
          case ALIAS:
          case MAP:
          case SCALAR:
          case SEQ:
            return true;
        }
      return false;
    }
    var hasAnchor = (node) => (isScalar(node) || isCollection(node)) && !!node.anchor;
    exports.ALIAS = ALIAS;
    exports.DOC = DOC;
    exports.MAP = MAP;
    exports.NODE_TYPE = NODE_TYPE;
    exports.PAIR = PAIR;
    exports.SCALAR = SCALAR;
    exports.SEQ = SEQ;
    exports.hasAnchor = hasAnchor;
    exports.isAlias = isAlias;
    exports.isCollection = isCollection;
    exports.isDocument = isDocument;
    exports.isMap = isMap;
    exports.isNode = isNode;
    exports.isPair = isPair;
    exports.isScalar = isScalar;
    exports.isSeq = isSeq;
  }
});

// node_modules/yaml/dist/visit.js
var require_visit = __commonJS({
  "node_modules/yaml/dist/visit.js"(exports) {
    "use strict";
    var identity = require_identity();
    var BREAK = /* @__PURE__ */ Symbol("break visit");
    var SKIP = /* @__PURE__ */ Symbol("skip children");
    var REMOVE = /* @__PURE__ */ Symbol("remove node");
    function visit(node, visitor) {
      const visitor_ = initVisitor(visitor);
      if (identity.isDocument(node)) {
        const cd = visit_(null, node.contents, visitor_, Object.freeze([node]));
        if (cd === REMOVE)
          node.contents = null;
      } else
        visit_(null, node, visitor_, Object.freeze([]));
    }
    visit.BREAK = BREAK;
    visit.SKIP = SKIP;
    visit.REMOVE = REMOVE;
    function visit_(key, node, visitor, path17) {
      const ctrl = callVisitor(key, node, visitor, path17);
      if (identity.isNode(ctrl) || identity.isPair(ctrl)) {
        replaceNode(key, path17, ctrl);
        return visit_(key, ctrl, visitor, path17);
      }
      if (typeof ctrl !== "symbol") {
        if (identity.isCollection(node)) {
          path17 = Object.freeze(path17.concat(node));
          for (let i = 0; i < node.items.length; ++i) {
            const ci = visit_(i, node.items[i], visitor, path17);
            if (typeof ci === "number")
              i = ci - 1;
            else if (ci === BREAK)
              return BREAK;
            else if (ci === REMOVE) {
              node.items.splice(i, 1);
              i -= 1;
            }
          }
        } else if (identity.isPair(node)) {
          path17 = Object.freeze(path17.concat(node));
          const ck = visit_("key", node.key, visitor, path17);
          if (ck === BREAK)
            return BREAK;
          else if (ck === REMOVE)
            node.key = null;
          const cv = visit_("value", node.value, visitor, path17);
          if (cv === BREAK)
            return BREAK;
          else if (cv === REMOVE)
            node.value = null;
        }
      }
      return ctrl;
    }
    async function visitAsync(node, visitor) {
      const visitor_ = initVisitor(visitor);
      if (identity.isDocument(node)) {
        const cd = await visitAsync_(null, node.contents, visitor_, Object.freeze([node]));
        if (cd === REMOVE)
          node.contents = null;
      } else
        await visitAsync_(null, node, visitor_, Object.freeze([]));
    }
    visitAsync.BREAK = BREAK;
    visitAsync.SKIP = SKIP;
    visitAsync.REMOVE = REMOVE;
    async function visitAsync_(key, node, visitor, path17) {
      const ctrl = await callVisitor(key, node, visitor, path17);
      if (identity.isNode(ctrl) || identity.isPair(ctrl)) {
        replaceNode(key, path17, ctrl);
        return visitAsync_(key, ctrl, visitor, path17);
      }
      if (typeof ctrl !== "symbol") {
        if (identity.isCollection(node)) {
          path17 = Object.freeze(path17.concat(node));
          for (let i = 0; i < node.items.length; ++i) {
            const ci = await visitAsync_(i, node.items[i], visitor, path17);
            if (typeof ci === "number")
              i = ci - 1;
            else if (ci === BREAK)
              return BREAK;
            else if (ci === REMOVE) {
              node.items.splice(i, 1);
              i -= 1;
            }
          }
        } else if (identity.isPair(node)) {
          path17 = Object.freeze(path17.concat(node));
          const ck = await visitAsync_("key", node.key, visitor, path17);
          if (ck === BREAK)
            return BREAK;
          else if (ck === REMOVE)
            node.key = null;
          const cv = await visitAsync_("value", node.value, visitor, path17);
          if (cv === BREAK)
            return BREAK;
          else if (cv === REMOVE)
            node.value = null;
        }
      }
      return ctrl;
    }
    function initVisitor(visitor) {
      if (typeof visitor === "object" && (visitor.Collection || visitor.Node || visitor.Value)) {
        return Object.assign({
          Alias: visitor.Node,
          Map: visitor.Node,
          Scalar: visitor.Node,
          Seq: visitor.Node
        }, visitor.Value && {
          Map: visitor.Value,
          Scalar: visitor.Value,
          Seq: visitor.Value
        }, visitor.Collection && {
          Map: visitor.Collection,
          Seq: visitor.Collection
        }, visitor);
      }
      return visitor;
    }
    function callVisitor(key, node, visitor, path17) {
      if (typeof visitor === "function")
        return visitor(key, node, path17);
      if (identity.isMap(node))
        return visitor.Map?.(key, node, path17);
      if (identity.isSeq(node))
        return visitor.Seq?.(key, node, path17);
      if (identity.isPair(node))
        return visitor.Pair?.(key, node, path17);
      if (identity.isScalar(node))
        return visitor.Scalar?.(key, node, path17);
      if (identity.isAlias(node))
        return visitor.Alias?.(key, node, path17);
      return void 0;
    }
    function replaceNode(key, path17, node) {
      const parent = path17[path17.length - 1];
      if (identity.isCollection(parent)) {
        parent.items[key] = node;
      } else if (identity.isPair(parent)) {
        if (key === "key")
          parent.key = node;
        else
          parent.value = node;
      } else if (identity.isDocument(parent)) {
        parent.contents = node;
      } else {
        const pt = identity.isAlias(parent) ? "alias" : "scalar";
        throw new Error(`Cannot replace node with ${pt} parent`);
      }
    }
    exports.visit = visit;
    exports.visitAsync = visitAsync;
  }
});

// node_modules/yaml/dist/doc/directives.js
var require_directives = __commonJS({
  "node_modules/yaml/dist/doc/directives.js"(exports) {
    "use strict";
    var identity = require_identity();
    var visit = require_visit();
    var escapeChars = {
      "!": "%21",
      ",": "%2C",
      "[": "%5B",
      "]": "%5D",
      "{": "%7B",
      "}": "%7D"
    };
    var escapeTagName = (tn) => tn.replace(/[!,[\]{}]/g, (ch) => escapeChars[ch]);
    var Directives = class _Directives {
      constructor(yaml, tags) {
        this.docStart = null;
        this.docEnd = false;
        this.yaml = Object.assign({}, _Directives.defaultYaml, yaml);
        this.tags = Object.assign({}, _Directives.defaultTags, tags);
      }
      clone() {
        const copy = new _Directives(this.yaml, this.tags);
        copy.docStart = this.docStart;
        return copy;
      }
      /**
       * During parsing, get a Directives instance for the current document and
       * update the stream state according to the current version's spec.
       */
      atDocument() {
        const res = new _Directives(this.yaml, this.tags);
        switch (this.yaml.version) {
          case "1.1":
            this.atNextDocument = true;
            break;
          case "1.2":
            this.atNextDocument = false;
            this.yaml = {
              explicit: _Directives.defaultYaml.explicit,
              version: "1.2"
            };
            this.tags = Object.assign({}, _Directives.defaultTags);
            break;
        }
        return res;
      }
      /**
       * @param onError - May be called even if the action was successful
       * @returns `true` on success
       */
      add(line, onError) {
        if (this.atNextDocument) {
          this.yaml = { explicit: _Directives.defaultYaml.explicit, version: "1.1" };
          this.tags = Object.assign({}, _Directives.defaultTags);
          this.atNextDocument = false;
        }
        const parts = line.trim().split(/[ \t]+/);
        const name = parts.shift();
        switch (name) {
          case "%TAG": {
            if (parts.length !== 2) {
              onError(0, "%TAG directive should contain exactly two parts");
              if (parts.length < 2)
                return false;
            }
            const [handle, prefix] = parts;
            this.tags[handle] = prefix;
            return true;
          }
          case "%YAML": {
            this.yaml.explicit = true;
            if (parts.length !== 1) {
              onError(0, "%YAML directive should contain exactly one part");
              return false;
            }
            const [version] = parts;
            if (version === "1.1" || version === "1.2") {
              this.yaml.version = version;
              return true;
            } else {
              const isValid = /^\d+\.\d+$/.test(version);
              onError(6, `Unsupported YAML version ${version}`, isValid);
              return false;
            }
          }
          default:
            onError(0, `Unknown directive ${name}`, true);
            return false;
        }
      }
      /**
       * Resolves a tag, matching handles to those defined in %TAG directives.
       *
       * @returns Resolved tag, which may also be the non-specific tag `'!'` or a
       *   `'!local'` tag, or `null` if unresolvable.
       */
      tagName(source, onError) {
        if (source === "!")
          return "!";
        if (source[0] !== "!") {
          onError(`Not a valid tag: ${source}`);
          return null;
        }
        if (source[1] === "<") {
          const verbatim = source.slice(2, -1);
          if (verbatim === "!" || verbatim === "!!") {
            onError(`Verbatim tags aren't resolved, so ${source} is invalid.`);
            return null;
          }
          if (source[source.length - 1] !== ">")
            onError("Verbatim tags must end with a >");
          return verbatim;
        }
        const [, handle, suffix] = source.match(/^(.*!)([^!]*)$/s);
        if (!suffix)
          onError(`The ${source} tag has no suffix`);
        const prefix = this.tags[handle];
        if (prefix) {
          try {
            return prefix + decodeURIComponent(suffix);
          } catch (error) {
            onError(String(error));
            return null;
          }
        }
        if (handle === "!")
          return source;
        onError(`Could not resolve tag: ${source}`);
        return null;
      }
      /**
       * Given a fully resolved tag, returns its printable string form,
       * taking into account current tag prefixes and defaults.
       */
      tagString(tag) {
        for (const [handle, prefix] of Object.entries(this.tags)) {
          if (tag.startsWith(prefix))
            return handle + escapeTagName(tag.substring(prefix.length));
        }
        return tag[0] === "!" ? tag : `!<${tag}>`;
      }
      toString(doc) {
        const lines = this.yaml.explicit ? [`%YAML ${this.yaml.version || "1.2"}`] : [];
        const tagEntries = Object.entries(this.tags);
        let tagNames;
        if (doc && tagEntries.length > 0 && identity.isNode(doc.contents)) {
          const tags = {};
          visit.visit(doc.contents, (_key, node) => {
            if (identity.isNode(node) && node.tag)
              tags[node.tag] = true;
          });
          tagNames = Object.keys(tags);
        } else
          tagNames = [];
        for (const [handle, prefix] of tagEntries) {
          if (handle === "!!" && prefix === "tag:yaml.org,2002:")
            continue;
          if (!doc || tagNames.some((tn) => tn.startsWith(prefix)))
            lines.push(`%TAG ${handle} ${prefix}`);
        }
        return lines.join("\n");
      }
    };
    Directives.defaultYaml = { explicit: false, version: "1.2" };
    Directives.defaultTags = { "!!": "tag:yaml.org,2002:" };
    exports.Directives = Directives;
  }
});

// node_modules/yaml/dist/doc/anchors.js
var require_anchors = __commonJS({
  "node_modules/yaml/dist/doc/anchors.js"(exports) {
    "use strict";
    var identity = require_identity();
    var visit = require_visit();
    function anchorIsValid(anchor) {
      if (/[\x00-\x19\s,[\]{}]/.test(anchor)) {
        const sa = JSON.stringify(anchor);
        const msg = `Anchor must not contain whitespace or control characters: ${sa}`;
        throw new Error(msg);
      }
      return true;
    }
    function anchorNames(root) {
      const anchors = /* @__PURE__ */ new Set();
      visit.visit(root, {
        Value(_key, node) {
          if (node.anchor)
            anchors.add(node.anchor);
        }
      });
      return anchors;
    }
    function findNewAnchor(prefix, exclude) {
      for (let i = 1; true; ++i) {
        const name = `${prefix}${i}`;
        if (!exclude.has(name))
          return name;
      }
    }
    function createNodeAnchors(doc, prefix) {
      const aliasObjects = [];
      const sourceObjects = /* @__PURE__ */ new Map();
      let prevAnchors = null;
      return {
        onAnchor: (source) => {
          aliasObjects.push(source);
          prevAnchors ?? (prevAnchors = anchorNames(doc));
          const anchor = findNewAnchor(prefix, prevAnchors);
          prevAnchors.add(anchor);
          return anchor;
        },
        /**
         * With circular references, the source node is only resolved after all
         * of its child nodes are. This is why anchors are set only after all of
         * the nodes have been created.
         */
        setAnchors: () => {
          for (const source of aliasObjects) {
            const ref = sourceObjects.get(source);
            if (typeof ref === "object" && ref.anchor && (identity.isScalar(ref.node) || identity.isCollection(ref.node))) {
              ref.node.anchor = ref.anchor;
            } else {
              const error = new Error("Failed to resolve repeated object (this should not happen)");
              error.source = source;
              throw error;
            }
          }
        },
        sourceObjects
      };
    }
    exports.anchorIsValid = anchorIsValid;
    exports.anchorNames = anchorNames;
    exports.createNodeAnchors = createNodeAnchors;
    exports.findNewAnchor = findNewAnchor;
  }
});

// node_modules/yaml/dist/doc/applyReviver.js
var require_applyReviver = __commonJS({
  "node_modules/yaml/dist/doc/applyReviver.js"(exports) {
    "use strict";
    function applyReviver(reviver, obj, key, val) {
      if (val && typeof val === "object") {
        if (Array.isArray(val)) {
          for (let i = 0, len = val.length; i < len; ++i) {
            const v0 = val[i];
            const v1 = applyReviver(reviver, val, String(i), v0);
            if (v1 === void 0)
              delete val[i];
            else if (v1 !== v0)
              val[i] = v1;
          }
        } else if (val instanceof Map) {
          for (const k of Array.from(val.keys())) {
            const v0 = val.get(k);
            const v1 = applyReviver(reviver, val, k, v0);
            if (v1 === void 0)
              val.delete(k);
            else if (v1 !== v0)
              val.set(k, v1);
          }
        } else if (val instanceof Set) {
          for (const v0 of Array.from(val)) {
            const v1 = applyReviver(reviver, val, v0, v0);
            if (v1 === void 0)
              val.delete(v0);
            else if (v1 !== v0) {
              val.delete(v0);
              val.add(v1);
            }
          }
        } else {
          for (const [k, v0] of Object.entries(val)) {
            const v1 = applyReviver(reviver, val, k, v0);
            if (v1 === void 0)
              delete val[k];
            else if (v1 !== v0)
              val[k] = v1;
          }
        }
      }
      return reviver.call(obj, key, val);
    }
    exports.applyReviver = applyReviver;
  }
});

// node_modules/yaml/dist/nodes/toJS.js
var require_toJS = __commonJS({
  "node_modules/yaml/dist/nodes/toJS.js"(exports) {
    "use strict";
    var identity = require_identity();
    function toJS(value, arg, ctx) {
      if (Array.isArray(value))
        return value.map((v, i) => toJS(v, String(i), ctx));
      if (value && typeof value.toJSON === "function") {
        if (!ctx || !identity.hasAnchor(value))
          return value.toJSON(arg, ctx);
        const data = { aliasCount: 0, count: 1, res: void 0 };
        ctx.anchors.set(value, data);
        ctx.onCreate = (res2) => {
          data.res = res2;
          delete ctx.onCreate;
        };
        const res = value.toJSON(arg, ctx);
        if (ctx.onCreate)
          ctx.onCreate(res);
        return res;
      }
      if (typeof value === "bigint" && !ctx?.keep)
        return Number(value);
      return value;
    }
    exports.toJS = toJS;
  }
});

// node_modules/yaml/dist/nodes/Node.js
var require_Node = __commonJS({
  "node_modules/yaml/dist/nodes/Node.js"(exports) {
    "use strict";
    var applyReviver = require_applyReviver();
    var identity = require_identity();
    var toJS = require_toJS();
    var NodeBase = class {
      constructor(type) {
        Object.defineProperty(this, identity.NODE_TYPE, { value: type });
      }
      /** Create a copy of this node.  */
      clone() {
        const copy = Object.create(Object.getPrototypeOf(this), Object.getOwnPropertyDescriptors(this));
        if (this.range)
          copy.range = this.range.slice();
        return copy;
      }
      /** A plain JavaScript representation of this node. */
      toJS(doc, { mapAsMap, maxAliasCount, onAnchor, reviver } = {}) {
        if (!identity.isDocument(doc))
          throw new TypeError("A document argument is required");
        const ctx = {
          anchors: /* @__PURE__ */ new Map(),
          doc,
          keep: true,
          mapAsMap: mapAsMap === true,
          mapKeyWarned: false,
          maxAliasCount: typeof maxAliasCount === "number" ? maxAliasCount : 100
        };
        const res = toJS.toJS(this, "", ctx);
        if (typeof onAnchor === "function")
          for (const { count, res: res2 } of ctx.anchors.values())
            onAnchor(res2, count);
        return typeof reviver === "function" ? applyReviver.applyReviver(reviver, { "": res }, "", res) : res;
      }
    };
    exports.NodeBase = NodeBase;
  }
});

// node_modules/yaml/dist/nodes/Alias.js
var require_Alias = __commonJS({
  "node_modules/yaml/dist/nodes/Alias.js"(exports) {
    "use strict";
    var anchors = require_anchors();
    var visit = require_visit();
    var identity = require_identity();
    var Node = require_Node();
    var toJS = require_toJS();
    var Alias = class extends Node.NodeBase {
      constructor(source) {
        super(identity.ALIAS);
        this.source = source;
        Object.defineProperty(this, "tag", {
          set() {
            throw new Error("Alias nodes cannot have tags");
          }
        });
      }
      /**
       * Resolve the value of this alias within `doc`, finding the last
       * instance of the `source` anchor before this node.
       */
      resolve(doc, ctx) {
        if (ctx?.maxAliasCount === 0)
          throw new ReferenceError("Alias resolution is disabled");
        let nodes;
        if (ctx?.aliasResolveCache) {
          nodes = ctx.aliasResolveCache;
        } else {
          nodes = [];
          visit.visit(doc, {
            Node: (_key, node) => {
              if (identity.isAlias(node) || identity.hasAnchor(node))
                nodes.push(node);
            }
          });
          if (ctx)
            ctx.aliasResolveCache = nodes;
        }
        let found = void 0;
        for (const node of nodes) {
          if (node === this)
            break;
          if (node.anchor === this.source)
            found = node;
        }
        return found;
      }
      toJSON(_arg, ctx) {
        if (!ctx)
          return { source: this.source };
        const { anchors: anchors2, doc, maxAliasCount } = ctx;
        const source = this.resolve(doc, ctx);
        if (!source) {
          const msg = `Unresolved alias (the anchor must be set before the alias): ${this.source}`;
          throw new ReferenceError(msg);
        }
        let data = anchors2.get(source);
        if (!data) {
          toJS.toJS(source, null, ctx);
          data = anchors2.get(source);
        }
        if (data?.res === void 0) {
          const msg = "This should not happen: Alias anchor was not resolved?";
          throw new ReferenceError(msg);
        }
        if (maxAliasCount >= 0) {
          data.count += 1;
          if (data.aliasCount === 0)
            data.aliasCount = getAliasCount(doc, source, anchors2);
          if (data.count * data.aliasCount > maxAliasCount) {
            const msg = "Excessive alias count indicates a resource exhaustion attack";
            throw new ReferenceError(msg);
          }
        }
        return data.res;
      }
      toString(ctx, _onComment, _onChompKeep) {
        const src = `*${this.source}`;
        if (ctx) {
          anchors.anchorIsValid(this.source);
          if (ctx.options.verifyAliasOrder && !ctx.anchors.has(this.source)) {
            const msg = `Unresolved alias (the anchor must be set before the alias): ${this.source}`;
            throw new Error(msg);
          }
          if (ctx.implicitKey)
            return `${src} `;
        }
        return src;
      }
    };
    function getAliasCount(doc, node, anchors2) {
      if (identity.isAlias(node)) {
        const source = node.resolve(doc);
        const anchor = anchors2 && source && anchors2.get(source);
        return anchor ? anchor.count * anchor.aliasCount : 0;
      } else if (identity.isCollection(node)) {
        let count = 0;
        for (const item of node.items) {
          const c = getAliasCount(doc, item, anchors2);
          if (c > count)
            count = c;
        }
        return count;
      } else if (identity.isPair(node)) {
        const kc = getAliasCount(doc, node.key, anchors2);
        const vc = getAliasCount(doc, node.value, anchors2);
        return Math.max(kc, vc);
      }
      return 1;
    }
    exports.Alias = Alias;
  }
});

// node_modules/yaml/dist/nodes/Scalar.js
var require_Scalar = __commonJS({
  "node_modules/yaml/dist/nodes/Scalar.js"(exports) {
    "use strict";
    var identity = require_identity();
    var Node = require_Node();
    var toJS = require_toJS();
    var isScalarValue = (value) => !value || typeof value !== "function" && typeof value !== "object";
    var Scalar = class extends Node.NodeBase {
      constructor(value) {
        super(identity.SCALAR);
        this.value = value;
      }
      toJSON(arg, ctx) {
        return ctx?.keep ? this.value : toJS.toJS(this.value, arg, ctx);
      }
      toString() {
        return String(this.value);
      }
    };
    Scalar.BLOCK_FOLDED = "BLOCK_FOLDED";
    Scalar.BLOCK_LITERAL = "BLOCK_LITERAL";
    Scalar.PLAIN = "PLAIN";
    Scalar.QUOTE_DOUBLE = "QUOTE_DOUBLE";
    Scalar.QUOTE_SINGLE = "QUOTE_SINGLE";
    exports.Scalar = Scalar;
    exports.isScalarValue = isScalarValue;
  }
});

// node_modules/yaml/dist/doc/createNode.js
var require_createNode = __commonJS({
  "node_modules/yaml/dist/doc/createNode.js"(exports) {
    "use strict";
    var Alias = require_Alias();
    var identity = require_identity();
    var Scalar = require_Scalar();
    var defaultTagPrefix = "tag:yaml.org,2002:";
    function findTagObject(value, tagName, tags) {
      if (tagName) {
        const match = tags.filter((t) => t.tag === tagName);
        const tagObj = match.find((t) => !t.format) ?? match[0];
        if (!tagObj)
          throw new Error(`Tag ${tagName} not found`);
        return tagObj;
      }
      return tags.find((t) => t.identify?.(value) && !t.format);
    }
    function createNode(value, tagName, ctx) {
      if (identity.isDocument(value))
        value = value.contents;
      if (identity.isNode(value))
        return value;
      if (identity.isPair(value)) {
        const map = ctx.schema[identity.MAP].createNode?.(ctx.schema, null, ctx);
        map.items.push(value);
        return map;
      }
      if (value instanceof String || value instanceof Number || value instanceof Boolean || typeof BigInt !== "undefined" && value instanceof BigInt) {
        value = value.valueOf();
      }
      const { aliasDuplicateObjects, onAnchor, onTagObj, schema, sourceObjects } = ctx;
      let ref = void 0;
      if (aliasDuplicateObjects && value && typeof value === "object") {
        ref = sourceObjects.get(value);
        if (ref) {
          ref.anchor ?? (ref.anchor = onAnchor(value));
          return new Alias.Alias(ref.anchor);
        } else {
          ref = { anchor: null, node: null };
          sourceObjects.set(value, ref);
        }
      }
      if (tagName?.startsWith("!!"))
        tagName = defaultTagPrefix + tagName.slice(2);
      let tagObj = findTagObject(value, tagName, schema.tags);
      if (!tagObj) {
        if (value && typeof value.toJSON === "function") {
          value = value.toJSON();
        }
        if (!value || typeof value !== "object") {
          const node2 = new Scalar.Scalar(value);
          if (ref)
            ref.node = node2;
          return node2;
        }
        tagObj = value instanceof Map ? schema[identity.MAP] : Symbol.iterator in Object(value) ? schema[identity.SEQ] : schema[identity.MAP];
      }
      if (onTagObj) {
        onTagObj(tagObj);
        delete ctx.onTagObj;
      }
      const node = tagObj?.createNode ? tagObj.createNode(ctx.schema, value, ctx) : typeof tagObj?.nodeClass?.from === "function" ? tagObj.nodeClass.from(ctx.schema, value, ctx) : new Scalar.Scalar(value);
      if (tagName)
        node.tag = tagName;
      else if (!tagObj.default)
        node.tag = tagObj.tag;
      if (ref)
        ref.node = node;
      return node;
    }
    exports.createNode = createNode;
  }
});

// node_modules/yaml/dist/nodes/Collection.js
var require_Collection = __commonJS({
  "node_modules/yaml/dist/nodes/Collection.js"(exports) {
    "use strict";
    var createNode = require_createNode();
    var identity = require_identity();
    var Node = require_Node();
    function collectionFromPath(schema, path17, value) {
      let v = value;
      for (let i = path17.length - 1; i >= 0; --i) {
        const k = path17[i];
        if (typeof k === "number" && Number.isInteger(k) && k >= 0) {
          const a = [];
          a[k] = v;
          v = a;
        } else {
          v = /* @__PURE__ */ new Map([[k, v]]);
        }
      }
      return createNode.createNode(v, void 0, {
        aliasDuplicateObjects: false,
        keepUndefined: false,
        onAnchor: () => {
          throw new Error("This should not happen, please report a bug.");
        },
        schema,
        sourceObjects: /* @__PURE__ */ new Map()
      });
    }
    var isEmptyPath = (path17) => path17 == null || typeof path17 === "object" && !!path17[Symbol.iterator]().next().done;
    var Collection = class extends Node.NodeBase {
      constructor(type, schema) {
        super(type);
        Object.defineProperty(this, "schema", {
          value: schema,
          configurable: true,
          enumerable: false,
          writable: true
        });
      }
      /**
       * Create a copy of this collection.
       *
       * @param schema - If defined, overwrites the original's schema
       */
      clone(schema) {
        const copy = Object.create(Object.getPrototypeOf(this), Object.getOwnPropertyDescriptors(this));
        if (schema)
          copy.schema = schema;
        copy.items = copy.items.map((it) => identity.isNode(it) || identity.isPair(it) ? it.clone(schema) : it);
        if (this.range)
          copy.range = this.range.slice();
        return copy;
      }
      /**
       * Adds a value to the collection. For `!!map` and `!!omap` the value must
       * be a Pair instance or a `{ key, value }` object, which may not have a key
       * that already exists in the map.
       */
      addIn(path17, value) {
        if (isEmptyPath(path17))
          this.add(value);
        else {
          const [key, ...rest] = path17;
          const node = this.get(key, true);
          if (identity.isCollection(node))
            node.addIn(rest, value);
          else if (node === void 0 && this.schema)
            this.set(key, collectionFromPath(this.schema, rest, value));
          else
            throw new Error(`Expected YAML collection at ${key}. Remaining path: ${rest}`);
        }
      }
      /**
       * Removes a value from the collection.
       * @returns `true` if the item was found and removed.
       */
      deleteIn(path17) {
        const [key, ...rest] = path17;
        if (rest.length === 0)
          return this.delete(key);
        const node = this.get(key, true);
        if (identity.isCollection(node))
          return node.deleteIn(rest);
        else
          throw new Error(`Expected YAML collection at ${key}. Remaining path: ${rest}`);
      }
      /**
       * Returns item at `key`, or `undefined` if not found. By default unwraps
       * scalar values from their surrounding node; to disable set `keepScalar` to
       * `true` (collections are always returned intact).
       */
      getIn(path17, keepScalar) {
        const [key, ...rest] = path17;
        const node = this.get(key, true);
        if (rest.length === 0)
          return !keepScalar && identity.isScalar(node) ? node.value : node;
        else
          return identity.isCollection(node) ? node.getIn(rest, keepScalar) : void 0;
      }
      hasAllNullValues(allowScalar) {
        return this.items.every((node) => {
          if (!identity.isPair(node))
            return false;
          const n = node.value;
          return n == null || allowScalar && identity.isScalar(n) && n.value == null && !n.commentBefore && !n.comment && !n.tag;
        });
      }
      /**
       * Checks if the collection includes a value with the key `key`.
       */
      hasIn(path17) {
        const [key, ...rest] = path17;
        if (rest.length === 0)
          return this.has(key);
        const node = this.get(key, true);
        return identity.isCollection(node) ? node.hasIn(rest) : false;
      }
      /**
       * Sets a value in this collection. For `!!set`, `value` needs to be a
       * boolean to add/remove the item from the set.
       */
      setIn(path17, value) {
        const [key, ...rest] = path17;
        if (rest.length === 0) {
          this.set(key, value);
        } else {
          const node = this.get(key, true);
          if (identity.isCollection(node))
            node.setIn(rest, value);
          else if (node === void 0 && this.schema)
            this.set(key, collectionFromPath(this.schema, rest, value));
          else
            throw new Error(`Expected YAML collection at ${key}. Remaining path: ${rest}`);
        }
      }
    };
    exports.Collection = Collection;
    exports.collectionFromPath = collectionFromPath;
    exports.isEmptyPath = isEmptyPath;
  }
});

// node_modules/yaml/dist/stringify/stringifyComment.js
var require_stringifyComment = __commonJS({
  "node_modules/yaml/dist/stringify/stringifyComment.js"(exports) {
    "use strict";
    var stringifyComment = (str2) => str2.replace(/^(?!$)(?: $)?/gm, "#");
    function indentComment(comment, indent) {
      if (/^\n+$/.test(comment))
        return comment.substring(1);
      return indent ? comment.replace(/^(?! *$)/gm, indent) : comment;
    }
    var lineComment = (str2, indent, comment) => str2.endsWith("\n") ? indentComment(comment, indent) : comment.includes("\n") ? "\n" + indentComment(comment, indent) : (str2.endsWith(" ") ? "" : " ") + comment;
    exports.indentComment = indentComment;
    exports.lineComment = lineComment;
    exports.stringifyComment = stringifyComment;
  }
});

// node_modules/yaml/dist/stringify/foldFlowLines.js
var require_foldFlowLines = __commonJS({
  "node_modules/yaml/dist/stringify/foldFlowLines.js"(exports) {
    "use strict";
    var FOLD_FLOW = "flow";
    var FOLD_BLOCK = "block";
    var FOLD_QUOTED = "quoted";
    function foldFlowLines(text, indent, mode = "flow", { indentAtStart, lineWidth = 80, minContentWidth = 20, onFold, onOverflow } = {}) {
      if (!lineWidth || lineWidth < 0)
        return text;
      if (lineWidth < minContentWidth)
        minContentWidth = 0;
      const endStep = Math.max(1 + minContentWidth, 1 + lineWidth - indent.length);
      if (text.length <= endStep)
        return text;
      const folds = [];
      const escapedFolds = {};
      let end = lineWidth - indent.length;
      if (typeof indentAtStart === "number") {
        if (indentAtStart > lineWidth - Math.max(2, minContentWidth))
          folds.push(0);
        else
          end = lineWidth - indentAtStart;
      }
      let split = void 0;
      let prev = void 0;
      let overflow = false;
      let i = -1;
      let escStart = -1;
      let escEnd = -1;
      if (mode === FOLD_BLOCK) {
        i = consumeMoreIndentedLines(text, i, indent.length);
        if (i !== -1)
          end = i + endStep;
      }
      for (let ch; ch = text[i += 1]; ) {
        if (mode === FOLD_QUOTED && ch === "\\") {
          escStart = i;
          switch (text[i + 1]) {
            case "x":
              i += 3;
              break;
            case "u":
              i += 5;
              break;
            case "U":
              i += 9;
              break;
            default:
              i += 1;
          }
          escEnd = i;
        }
        if (ch === "\n") {
          if (mode === FOLD_BLOCK)
            i = consumeMoreIndentedLines(text, i, indent.length);
          end = i + indent.length + endStep;
          split = void 0;
        } else {
          if (ch === " " && prev && prev !== " " && prev !== "\n" && prev !== "	") {
            const next = text[i + 1];
            if (next && next !== " " && next !== "\n" && next !== "	")
              split = i;
          }
          if (i >= end) {
            if (split) {
              folds.push(split);
              end = split + endStep;
              split = void 0;
            } else if (mode === FOLD_QUOTED) {
              while (prev === " " || prev === "	") {
                prev = ch;
                ch = text[i += 1];
                overflow = true;
              }
              const j = i > escEnd + 1 ? i - 2 : escStart - 1;
              if (escapedFolds[j])
                return text;
              folds.push(j);
              escapedFolds[j] = true;
              end = j + endStep;
              split = void 0;
            } else {
              overflow = true;
            }
          }
        }
        prev = ch;
      }
      if (overflow && onOverflow)
        onOverflow();
      if (folds.length === 0)
        return text;
      if (onFold)
        onFold();
      let res = text.slice(0, folds[0]);
      for (let i2 = 0; i2 < folds.length; ++i2) {
        const fold = folds[i2];
        const end2 = folds[i2 + 1] || text.length;
        if (fold === 0)
          res = `
${indent}${text.slice(0, end2)}`;
        else {
          if (mode === FOLD_QUOTED && escapedFolds[fold])
            res += `${text[fold]}\\`;
          res += `
${indent}${text.slice(fold + 1, end2)}`;
        }
      }
      return res;
    }
    function consumeMoreIndentedLines(text, i, indent) {
      let end = i;
      let start = i + 1;
      let ch = text[start];
      while (ch === " " || ch === "	") {
        if (i < start + indent) {
          ch = text[++i];
        } else {
          do {
            ch = text[++i];
          } while (ch && ch !== "\n");
          end = i;
          start = i + 1;
          ch = text[start];
        }
      }
      return end;
    }
    exports.FOLD_BLOCK = FOLD_BLOCK;
    exports.FOLD_FLOW = FOLD_FLOW;
    exports.FOLD_QUOTED = FOLD_QUOTED;
    exports.foldFlowLines = foldFlowLines;
  }
});

// node_modules/yaml/dist/stringify/stringifyString.js
var require_stringifyString = __commonJS({
  "node_modules/yaml/dist/stringify/stringifyString.js"(exports) {
    "use strict";
    var Scalar = require_Scalar();
    var foldFlowLines = require_foldFlowLines();
    var getFoldOptions = (ctx, isBlock) => ({
      indentAtStart: isBlock ? ctx.indent.length : ctx.indentAtStart,
      lineWidth: ctx.options.lineWidth,
      minContentWidth: ctx.options.minContentWidth
    });
    var containsDocumentMarker = (str2) => /^(%|---|\.\.\.)/m.test(str2);
    function lineLengthOverLimit(str2, lineWidth, indentLength) {
      if (!lineWidth || lineWidth < 0)
        return false;
      const limit = lineWidth - indentLength;
      const strLen = str2.length;
      if (strLen <= limit)
        return false;
      for (let i = 0, start = 0; i < strLen; ++i) {
        if (str2[i] === "\n") {
          if (i - start > limit)
            return true;
          start = i + 1;
          if (strLen - start <= limit)
            return false;
        }
      }
      return true;
    }
    function doubleQuotedString(value, ctx) {
      const json = JSON.stringify(value);
      if (ctx.options.doubleQuotedAsJSON)
        return json;
      const { implicitKey } = ctx;
      const minMultiLineLength = ctx.options.doubleQuotedMinMultiLineLength;
      const indent = ctx.indent || (containsDocumentMarker(value) ? "  " : "");
      let str2 = "";
      let start = 0;
      for (let i = 0, ch = json[i]; ch; ch = json[++i]) {
        if (ch === " " && json[i + 1] === "\\" && json[i + 2] === "n") {
          str2 += json.slice(start, i) + "\\ ";
          i += 1;
          start = i;
          ch = "\\";
        }
        if (ch === "\\")
          switch (json[i + 1]) {
            case "u":
              {
                str2 += json.slice(start, i);
                const code = json.substr(i + 2, 4);
                switch (code) {
                  case "0000":
                    str2 += "\\0";
                    break;
                  case "0007":
                    str2 += "\\a";
                    break;
                  case "000b":
                    str2 += "\\v";
                    break;
                  case "001b":
                    str2 += "\\e";
                    break;
                  case "0085":
                    str2 += "\\N";
                    break;
                  case "00a0":
                    str2 += "\\_";
                    break;
                  case "2028":
                    str2 += "\\L";
                    break;
                  case "2029":
                    str2 += "\\P";
                    break;
                  default:
                    if (code.substr(0, 2) === "00")
                      str2 += "\\x" + code.substr(2);
                    else
                      str2 += json.substr(i, 6);
                }
                i += 5;
                start = i + 1;
              }
              break;
            case "n":
              if (implicitKey || json[i + 2] === '"' || json.length < minMultiLineLength) {
                i += 1;
              } else {
                str2 += json.slice(start, i) + "\n\n";
                while (json[i + 2] === "\\" && json[i + 3] === "n" && json[i + 4] !== '"') {
                  str2 += "\n";
                  i += 2;
                }
                str2 += indent;
                if (json[i + 2] === " ")
                  str2 += "\\";
                i += 1;
                start = i + 1;
              }
              break;
            default:
              i += 1;
          }
      }
      str2 = start ? str2 + json.slice(start) : json;
      return implicitKey ? str2 : foldFlowLines.foldFlowLines(str2, indent, foldFlowLines.FOLD_QUOTED, getFoldOptions(ctx, false));
    }
    function singleQuotedString(value, ctx) {
      if (ctx.options.singleQuote === false || ctx.implicitKey && value.includes("\n") || /[ \t]\n|\n[ \t]/.test(value))
        return doubleQuotedString(value, ctx);
      const indent = ctx.indent || (containsDocumentMarker(value) ? "  " : "");
      const res = "'" + value.replace(/'/g, "''").replace(/\n+/g, `$&
${indent}`) + "'";
      return ctx.implicitKey ? res : foldFlowLines.foldFlowLines(res, indent, foldFlowLines.FOLD_FLOW, getFoldOptions(ctx, false));
    }
    function quotedString(value, ctx) {
      const { singleQuote } = ctx.options;
      let qs;
      if (singleQuote === false)
        qs = doubleQuotedString;
      else {
        const hasDouble = value.includes('"');
        const hasSingle = value.includes("'");
        if (hasDouble && !hasSingle)
          qs = singleQuotedString;
        else if (hasSingle && !hasDouble)
          qs = doubleQuotedString;
        else
          qs = singleQuote ? singleQuotedString : doubleQuotedString;
      }
      return qs(value, ctx);
    }
    var blockEndNewlines;
    try {
      blockEndNewlines = new RegExp("(^|(?<!\n))\n+(?!\n|$)", "g");
    } catch {
      blockEndNewlines = /\n+(?!\n|$)/g;
    }
    function blockString({ comment, type, value }, ctx, onComment, onChompKeep) {
      const { blockQuote, commentString, lineWidth } = ctx.options;
      if (!blockQuote || /\n[\t ]+$/.test(value)) {
        return quotedString(value, ctx);
      }
      const indent = ctx.indent || (ctx.forceBlockIndent || containsDocumentMarker(value) ? "  " : "");
      const literal = blockQuote === "literal" ? true : blockQuote === "folded" || type === Scalar.Scalar.BLOCK_FOLDED ? false : type === Scalar.Scalar.BLOCK_LITERAL ? true : !lineLengthOverLimit(value, lineWidth, indent.length);
      if (!value)
        return literal ? "|\n" : ">\n";
      let chomp;
      let endStart;
      for (endStart = value.length; endStart > 0; --endStart) {
        const ch = value[endStart - 1];
        if (ch !== "\n" && ch !== "	" && ch !== " ")
          break;
      }
      let end = value.substring(endStart);
      const endNlPos = end.indexOf("\n");
      if (endNlPos === -1) {
        chomp = "-";
      } else if (value === end || endNlPos !== end.length - 1) {
        chomp = "+";
        if (onChompKeep)
          onChompKeep();
      } else {
        chomp = "";
      }
      if (end) {
        value = value.slice(0, -end.length);
        if (end[end.length - 1] === "\n")
          end = end.slice(0, -1);
        end = end.replace(blockEndNewlines, `$&${indent}`);
      }
      let startWithSpace = false;
      let startEnd;
      let startNlPos = -1;
      for (startEnd = 0; startEnd < value.length; ++startEnd) {
        const ch = value[startEnd];
        if (ch === " ")
          startWithSpace = true;
        else if (ch === "\n")
          startNlPos = startEnd;
        else
          break;
      }
      let start = value.substring(0, startNlPos < startEnd ? startNlPos + 1 : startEnd);
      if (start) {
        value = value.substring(start.length);
        start = start.replace(/\n+/g, `$&${indent}`);
      }
      const indentSize = indent ? "2" : "1";
      let header = (startWithSpace ? indentSize : "") + chomp;
      if (comment) {
        header += " " + commentString(comment.replace(/ ?[\r\n]+/g, " "));
        if (onComment)
          onComment();
      }
      if (!literal) {
        const foldedValue = value.replace(/\n+/g, "\n$&").replace(/(?:^|\n)([\t ].*)(?:([\n\t ]*)\n(?![\n\t ]))?/g, "$1$2").replace(/\n+/g, `$&${indent}`);
        let literalFallback = false;
        const foldOptions = getFoldOptions(ctx, true);
        if (blockQuote !== "folded" && type !== Scalar.Scalar.BLOCK_FOLDED) {
          foldOptions.onOverflow = () => {
            literalFallback = true;
          };
        }
        const body = foldFlowLines.foldFlowLines(`${start}${foldedValue}${end}`, indent, foldFlowLines.FOLD_BLOCK, foldOptions);
        if (!literalFallback)
          return `>${header}
${indent}${body}`;
      }
      value = value.replace(/\n+/g, `$&${indent}`);
      return `|${header}
${indent}${start}${value}${end}`;
    }
    function plainString(item, ctx, onComment, onChompKeep) {
      const { type, value } = item;
      const { actualString, implicitKey, indent, indentStep, inFlow } = ctx;
      if (implicitKey && value.includes("\n") || inFlow && /[[\]{},]/.test(value)) {
        return quotedString(value, ctx);
      }
      if (/^[\n\t ,[\]{}#&*!|>'"%@`]|^[?-]$|^[?-][ \t]|[\n:][ \t]|[ \t]\n|[\n\t ]#|[\n\t :]$/.test(value)) {
        return implicitKey || inFlow || !value.includes("\n") ? quotedString(value, ctx) : blockString(item, ctx, onComment, onChompKeep);
      }
      if (!implicitKey && !inFlow && type !== Scalar.Scalar.PLAIN && value.includes("\n")) {
        return blockString(item, ctx, onComment, onChompKeep);
      }
      if (containsDocumentMarker(value)) {
        if (indent === "") {
          ctx.forceBlockIndent = true;
          return blockString(item, ctx, onComment, onChompKeep);
        } else if (implicitKey && indent === indentStep) {
          return quotedString(value, ctx);
        }
      }
      const str2 = value.replace(/\n+/g, `$&
${indent}`);
      if (actualString) {
        const test = (tag) => tag.default && tag.tag !== "tag:yaml.org,2002:str" && tag.test?.test(str2);
        const { compat, tags } = ctx.doc.schema;
        if (tags.some(test) || compat?.some(test))
          return quotedString(value, ctx);
      }
      return implicitKey ? str2 : foldFlowLines.foldFlowLines(str2, indent, foldFlowLines.FOLD_FLOW, getFoldOptions(ctx, false));
    }
    function stringifyString(item, ctx, onComment, onChompKeep) {
      const { implicitKey, inFlow } = ctx;
      const ss = typeof item.value === "string" ? item : Object.assign({}, item, { value: String(item.value) });
      let { type } = item;
      if (type !== Scalar.Scalar.QUOTE_DOUBLE) {
        if (/[\x00-\x08\x0b-\x1f\x7f-\x9f\u{D800}-\u{DFFF}]/u.test(ss.value))
          type = Scalar.Scalar.QUOTE_DOUBLE;
      }
      const _stringify = (_type) => {
        switch (_type) {
          case Scalar.Scalar.BLOCK_FOLDED:
          case Scalar.Scalar.BLOCK_LITERAL:
            return implicitKey || inFlow ? quotedString(ss.value, ctx) : blockString(ss, ctx, onComment, onChompKeep);
          case Scalar.Scalar.QUOTE_DOUBLE:
            return doubleQuotedString(ss.value, ctx);
          case Scalar.Scalar.QUOTE_SINGLE:
            return singleQuotedString(ss.value, ctx);
          case Scalar.Scalar.PLAIN:
            return plainString(ss, ctx, onComment, onChompKeep);
          default:
            return null;
        }
      };
      let res = _stringify(type);
      if (res === null) {
        const { defaultKeyType, defaultStringType } = ctx.options;
        const t = implicitKey && defaultKeyType || defaultStringType;
        res = _stringify(t);
        if (res === null)
          throw new Error(`Unsupported default string type ${t}`);
      }
      return res;
    }
    exports.stringifyString = stringifyString;
  }
});

// node_modules/yaml/dist/stringify/stringify.js
var require_stringify = __commonJS({
  "node_modules/yaml/dist/stringify/stringify.js"(exports) {
    "use strict";
    var anchors = require_anchors();
    var identity = require_identity();
    var stringifyComment = require_stringifyComment();
    var stringifyString = require_stringifyString();
    function createStringifyContext(doc, options) {
      const opt = Object.assign({
        blockQuote: true,
        commentString: stringifyComment.stringifyComment,
        defaultKeyType: null,
        defaultStringType: "PLAIN",
        directives: null,
        doubleQuotedAsJSON: false,
        doubleQuotedMinMultiLineLength: 40,
        falseStr: "false",
        flowCollectionPadding: true,
        indentSeq: true,
        lineWidth: 80,
        minContentWidth: 20,
        nullStr: "null",
        simpleKeys: false,
        singleQuote: null,
        trailingComma: false,
        trueStr: "true",
        verifyAliasOrder: true
      }, doc.schema.toStringOptions, options);
      let inFlow;
      switch (opt.collectionStyle) {
        case "block":
          inFlow = false;
          break;
        case "flow":
          inFlow = true;
          break;
        default:
          inFlow = null;
      }
      return {
        anchors: /* @__PURE__ */ new Set(),
        doc,
        flowCollectionPadding: opt.flowCollectionPadding ? " " : "",
        indent: "",
        indentStep: typeof opt.indent === "number" ? " ".repeat(opt.indent) : "  ",
        inFlow,
        options: opt
      };
    }
    function getTagObject(tags, item) {
      if (item.tag) {
        const match = tags.filter((t) => t.tag === item.tag);
        if (match.length > 0)
          return match.find((t) => t.format === item.format) ?? match[0];
      }
      let tagObj = void 0;
      let obj;
      if (identity.isScalar(item)) {
        obj = item.value;
        let match = tags.filter((t) => t.identify?.(obj));
        if (match.length > 1) {
          const testMatch = match.filter((t) => t.test);
          if (testMatch.length > 0)
            match = testMatch;
        }
        tagObj = match.find((t) => t.format === item.format) ?? match.find((t) => !t.format);
      } else {
        obj = item;
        tagObj = tags.find((t) => t.nodeClass && obj instanceof t.nodeClass);
      }
      if (!tagObj) {
        const name = obj?.constructor?.name ?? (obj === null ? "null" : typeof obj);
        throw new Error(`Tag not resolved for ${name} value`);
      }
      return tagObj;
    }
    function stringifyProps(node, tagObj, { anchors: anchors$1, doc }) {
      if (!doc.directives)
        return "";
      const props = [];
      const anchor = (identity.isScalar(node) || identity.isCollection(node)) && node.anchor;
      if (anchor && anchors.anchorIsValid(anchor)) {
        anchors$1.add(anchor);
        props.push(`&${anchor}`);
      }
      const tag = node.tag ?? (tagObj.default ? null : tagObj.tag);
      if (tag)
        props.push(doc.directives.tagString(tag));
      return props.join(" ");
    }
    function stringify(item, ctx, onComment, onChompKeep) {
      if (identity.isPair(item))
        return item.toString(ctx, onComment, onChompKeep);
      if (identity.isAlias(item)) {
        if (ctx.doc.directives)
          return item.toString(ctx);
        if (ctx.resolvedAliases?.has(item)) {
          throw new TypeError(`Cannot stringify circular structure without alias nodes`);
        } else {
          if (ctx.resolvedAliases)
            ctx.resolvedAliases.add(item);
          else
            ctx.resolvedAliases = /* @__PURE__ */ new Set([item]);
          item = item.resolve(ctx.doc);
        }
      }
      let tagObj = void 0;
      const node = identity.isNode(item) ? item : ctx.doc.createNode(item, { onTagObj: (o) => tagObj = o });
      tagObj ?? (tagObj = getTagObject(ctx.doc.schema.tags, node));
      const props = stringifyProps(node, tagObj, ctx);
      if (props.length > 0)
        ctx.indentAtStart = (ctx.indentAtStart ?? 0) + props.length + 1;
      const str2 = typeof tagObj.stringify === "function" ? tagObj.stringify(node, ctx, onComment, onChompKeep) : identity.isScalar(node) ? stringifyString.stringifyString(node, ctx, onComment, onChompKeep) : node.toString(ctx, onComment, onChompKeep);
      if (!props)
        return str2;
      return identity.isScalar(node) || str2[0] === "{" || str2[0] === "[" ? `${props} ${str2}` : `${props}
${ctx.indent}${str2}`;
    }
    exports.createStringifyContext = createStringifyContext;
    exports.stringify = stringify;
  }
});

// node_modules/yaml/dist/stringify/stringifyPair.js
var require_stringifyPair = __commonJS({
  "node_modules/yaml/dist/stringify/stringifyPair.js"(exports) {
    "use strict";
    var identity = require_identity();
    var Scalar = require_Scalar();
    var stringify = require_stringify();
    var stringifyComment = require_stringifyComment();
    function stringifyPair({ key, value }, ctx, onComment, onChompKeep) {
      const { allNullValues, doc, indent, indentStep, options: { commentString, indentSeq, simpleKeys } } = ctx;
      let keyComment = identity.isNode(key) && key.comment || null;
      if (simpleKeys) {
        if (keyComment) {
          throw new Error("With simple keys, key nodes cannot have comments");
        }
        if (identity.isCollection(key) || !identity.isNode(key) && typeof key === "object") {
          const msg = "With simple keys, collection cannot be used as a key value";
          throw new Error(msg);
        }
      }
      let explicitKey = !simpleKeys && (!key || keyComment && value == null && !ctx.inFlow || identity.isCollection(key) || (identity.isScalar(key) ? key.type === Scalar.Scalar.BLOCK_FOLDED || key.type === Scalar.Scalar.BLOCK_LITERAL : typeof key === "object"));
      ctx = Object.assign({}, ctx, {
        allNullValues: false,
        implicitKey: !explicitKey && (simpleKeys || !allNullValues),
        indent: indent + indentStep
      });
      let keyCommentDone = false;
      let chompKeep = false;
      let str2 = stringify.stringify(key, ctx, () => keyCommentDone = true, () => chompKeep = true);
      if (!explicitKey && !ctx.inFlow && str2.length > 1024) {
        if (simpleKeys)
          throw new Error("With simple keys, single line scalar must not span more than 1024 characters");
        explicitKey = true;
      }
      if (ctx.inFlow) {
        if (allNullValues || value == null) {
          if (keyCommentDone && onComment)
            onComment();
          return str2 === "" ? "?" : explicitKey ? `? ${str2}` : str2;
        }
      } else if (allNullValues && !simpleKeys || value == null && explicitKey) {
        str2 = `? ${str2}`;
        if (keyComment && !keyCommentDone) {
          str2 += stringifyComment.lineComment(str2, ctx.indent, commentString(keyComment));
        } else if (chompKeep && onChompKeep)
          onChompKeep();
        return str2;
      }
      if (keyCommentDone)
        keyComment = null;
      if (explicitKey) {
        if (keyComment)
          str2 += stringifyComment.lineComment(str2, ctx.indent, commentString(keyComment));
        str2 = `? ${str2}
${indent}:`;
      } else {
        str2 = `${str2}:`;
        if (keyComment)
          str2 += stringifyComment.lineComment(str2, ctx.indent, commentString(keyComment));
      }
      let vsb, vcb, valueComment;
      if (identity.isNode(value)) {
        vsb = !!value.spaceBefore;
        vcb = value.commentBefore;
        valueComment = value.comment;
      } else {
        vsb = false;
        vcb = null;
        valueComment = null;
        if (value && typeof value === "object")
          value = doc.createNode(value);
      }
      ctx.implicitKey = false;
      if (!explicitKey && !keyComment && identity.isScalar(value))
        ctx.indentAtStart = str2.length + 1;
      chompKeep = false;
      if (!indentSeq && indentStep.length >= 2 && !ctx.inFlow && !explicitKey && identity.isSeq(value) && !value.flow && !value.tag && !value.anchor) {
        ctx.indent = ctx.indent.substring(2);
      }
      let valueCommentDone = false;
      const valueStr = stringify.stringify(value, ctx, () => valueCommentDone = true, () => chompKeep = true);
      let ws = " ";
      if (keyComment || vsb || vcb) {
        ws = vsb ? "\n" : "";
        if (vcb) {
          const cs = commentString(vcb);
          ws += `
${stringifyComment.indentComment(cs, ctx.indent)}`;
        }
        if (valueStr === "" && !ctx.inFlow) {
          if (ws === "\n" && valueComment)
            ws = "\n\n";
        } else {
          ws += `
${ctx.indent}`;
        }
      } else if (!explicitKey && identity.isCollection(value)) {
        const vs0 = valueStr[0];
        const nl0 = valueStr.indexOf("\n");
        const hasNewline = nl0 !== -1;
        const flow = ctx.inFlow ?? value.flow ?? value.items.length === 0;
        if (hasNewline || !flow) {
          let hasPropsLine = false;
          if (hasNewline && (vs0 === "&" || vs0 === "!")) {
            let sp0 = valueStr.indexOf(" ");
            if (vs0 === "&" && sp0 !== -1 && sp0 < nl0 && valueStr[sp0 + 1] === "!") {
              sp0 = valueStr.indexOf(" ", sp0 + 1);
            }
            if (sp0 === -1 || nl0 < sp0)
              hasPropsLine = true;
          }
          if (!hasPropsLine)
            ws = `
${ctx.indent}`;
        }
      } else if (valueStr === "" || valueStr[0] === "\n") {
        ws = "";
      }
      str2 += ws + valueStr;
      if (ctx.inFlow) {
        if (valueCommentDone && onComment)
          onComment();
      } else if (valueComment && !valueCommentDone) {
        str2 += stringifyComment.lineComment(str2, ctx.indent, commentString(valueComment));
      } else if (chompKeep && onChompKeep) {
        onChompKeep();
      }
      return str2;
    }
    exports.stringifyPair = stringifyPair;
  }
});

// node_modules/yaml/dist/log.js
var require_log = __commonJS({
  "node_modules/yaml/dist/log.js"(exports) {
    "use strict";
    var node_process = __require("process");
    function debug(logLevel, ...messages) {
      if (logLevel === "debug")
        console.log(...messages);
    }
    function warn(logLevel, warning) {
      if (logLevel === "debug" || logLevel === "warn") {
        if (typeof node_process.emitWarning === "function")
          node_process.emitWarning(warning);
        else
          console.warn(warning);
      }
    }
    exports.debug = debug;
    exports.warn = warn;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/merge.js
var require_merge = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/merge.js"(exports) {
    "use strict";
    var identity = require_identity();
    var Scalar = require_Scalar();
    var MERGE_KEY = "<<";
    var merge = {
      identify: (value) => value === MERGE_KEY || typeof value === "symbol" && value.description === MERGE_KEY,
      default: "key",
      tag: "tag:yaml.org,2002:merge",
      test: /^<<$/,
      resolve: () => Object.assign(new Scalar.Scalar(Symbol(MERGE_KEY)), {
        addToJSMap: addMergeToJSMap
      }),
      stringify: () => MERGE_KEY
    };
    var isMergeKey = (ctx, key) => (merge.identify(key) || identity.isScalar(key) && (!key.type || key.type === Scalar.Scalar.PLAIN) && merge.identify(key.value)) && ctx?.doc.schema.tags.some((tag) => tag.tag === merge.tag && tag.default);
    function addMergeToJSMap(ctx, map, value) {
      const source = resolveAliasValue(ctx, value);
      if (identity.isSeq(source))
        for (const it of source.items)
          mergeValue(ctx, map, it);
      else if (Array.isArray(source))
        for (const it of source)
          mergeValue(ctx, map, it);
      else
        mergeValue(ctx, map, source);
    }
    function mergeValue(ctx, map, value) {
      const source = resolveAliasValue(ctx, value);
      if (!identity.isMap(source))
        throw new Error("Merge sources must be maps or map aliases");
      const srcMap = source.toJSON(null, ctx, Map);
      for (const [key, value2] of srcMap) {
        if (map instanceof Map) {
          if (!map.has(key))
            map.set(key, value2);
        } else if (map instanceof Set) {
          map.add(key);
        } else if (!Object.prototype.hasOwnProperty.call(map, key)) {
          Object.defineProperty(map, key, {
            value: value2,
            writable: true,
            enumerable: true,
            configurable: true
          });
        }
      }
      return map;
    }
    function resolveAliasValue(ctx, value) {
      return ctx && identity.isAlias(value) ? value.resolve(ctx.doc, ctx) : value;
    }
    exports.addMergeToJSMap = addMergeToJSMap;
    exports.isMergeKey = isMergeKey;
    exports.merge = merge;
  }
});

// node_modules/yaml/dist/nodes/addPairToJSMap.js
var require_addPairToJSMap = __commonJS({
  "node_modules/yaml/dist/nodes/addPairToJSMap.js"(exports) {
    "use strict";
    var log = require_log();
    var merge = require_merge();
    var stringify = require_stringify();
    var identity = require_identity();
    var toJS = require_toJS();
    function addPairToJSMap(ctx, map, { key, value }) {
      if (identity.isNode(key) && key.addToJSMap)
        key.addToJSMap(ctx, map, value);
      else if (merge.isMergeKey(ctx, key))
        merge.addMergeToJSMap(ctx, map, value);
      else {
        const jsKey = toJS.toJS(key, "", ctx);
        if (map instanceof Map) {
          map.set(jsKey, toJS.toJS(value, jsKey, ctx));
        } else if (map instanceof Set) {
          map.add(jsKey);
        } else {
          const stringKey = stringifyKey(key, jsKey, ctx);
          const jsValue = toJS.toJS(value, stringKey, ctx);
          if (stringKey in map)
            Object.defineProperty(map, stringKey, {
              value: jsValue,
              writable: true,
              enumerable: true,
              configurable: true
            });
          else
            map[stringKey] = jsValue;
        }
      }
      return map;
    }
    function stringifyKey(key, jsKey, ctx) {
      if (jsKey === null)
        return "";
      if (typeof jsKey !== "object")
        return String(jsKey);
      if (identity.isNode(key) && ctx?.doc) {
        const strCtx = stringify.createStringifyContext(ctx.doc, {});
        strCtx.anchors = /* @__PURE__ */ new Set();
        for (const node of ctx.anchors.keys())
          strCtx.anchors.add(node.anchor);
        strCtx.inFlow = true;
        strCtx.inStringifyKey = true;
        const strKey = key.toString(strCtx);
        if (!ctx.mapKeyWarned) {
          let jsonStr = JSON.stringify(strKey);
          if (jsonStr.length > 40)
            jsonStr = jsonStr.substring(0, 36) + '..."';
          log.warn(ctx.doc.options.logLevel, `Keys with collection values will be stringified due to JS Object restrictions: ${jsonStr}. Set mapAsMap: true to use object keys.`);
          ctx.mapKeyWarned = true;
        }
        return strKey;
      }
      return JSON.stringify(jsKey);
    }
    exports.addPairToJSMap = addPairToJSMap;
  }
});

// node_modules/yaml/dist/nodes/Pair.js
var require_Pair = __commonJS({
  "node_modules/yaml/dist/nodes/Pair.js"(exports) {
    "use strict";
    var createNode = require_createNode();
    var stringifyPair = require_stringifyPair();
    var addPairToJSMap = require_addPairToJSMap();
    var identity = require_identity();
    function createPair(key, value, ctx) {
      const k = createNode.createNode(key, void 0, ctx);
      const v = createNode.createNode(value, void 0, ctx);
      return new Pair(k, v);
    }
    var Pair = class _Pair {
      constructor(key, value = null) {
        Object.defineProperty(this, identity.NODE_TYPE, { value: identity.PAIR });
        this.key = key;
        this.value = value;
      }
      clone(schema) {
        let { key, value } = this;
        if (identity.isNode(key))
          key = key.clone(schema);
        if (identity.isNode(value))
          value = value.clone(schema);
        return new _Pair(key, value);
      }
      toJSON(_, ctx) {
        const pair = ctx?.mapAsMap ? /* @__PURE__ */ new Map() : {};
        return addPairToJSMap.addPairToJSMap(ctx, pair, this);
      }
      toString(ctx, onComment, onChompKeep) {
        return ctx?.doc ? stringifyPair.stringifyPair(this, ctx, onComment, onChompKeep) : JSON.stringify(this);
      }
    };
    exports.Pair = Pair;
    exports.createPair = createPair;
  }
});

// node_modules/yaml/dist/stringify/stringifyCollection.js
var require_stringifyCollection = __commonJS({
  "node_modules/yaml/dist/stringify/stringifyCollection.js"(exports) {
    "use strict";
    var identity = require_identity();
    var stringify = require_stringify();
    var stringifyComment = require_stringifyComment();
    function stringifyCollection(collection, ctx, options) {
      const flow = ctx.inFlow ?? collection.flow;
      const stringify2 = flow ? stringifyFlowCollection : stringifyBlockCollection;
      return stringify2(collection, ctx, options);
    }
    function stringifyBlockCollection({ comment, items }, ctx, { blockItemPrefix, flowChars, itemIndent, onChompKeep, onComment }) {
      const { indent, options: { commentString } } = ctx;
      const itemCtx = Object.assign({}, ctx, { indent: itemIndent, type: null });
      let chompKeep = false;
      const lines = [];
      for (let i = 0; i < items.length; ++i) {
        const item = items[i];
        let comment2 = null;
        if (identity.isNode(item)) {
          if (!chompKeep && item.spaceBefore)
            lines.push("");
          addCommentBefore(ctx, lines, item.commentBefore, chompKeep);
          if (item.comment)
            comment2 = item.comment;
        } else if (identity.isPair(item)) {
          const ik = identity.isNode(item.key) ? item.key : null;
          if (ik) {
            if (!chompKeep && ik.spaceBefore)
              lines.push("");
            addCommentBefore(ctx, lines, ik.commentBefore, chompKeep);
          }
        }
        chompKeep = false;
        let str3 = stringify.stringify(item, itemCtx, () => comment2 = null, () => chompKeep = true);
        if (comment2)
          str3 += stringifyComment.lineComment(str3, itemIndent, commentString(comment2));
        if (chompKeep && comment2)
          chompKeep = false;
        lines.push(blockItemPrefix + str3);
      }
      let str2;
      if (lines.length === 0) {
        str2 = flowChars.start + flowChars.end;
      } else {
        str2 = lines[0];
        for (let i = 1; i < lines.length; ++i) {
          const line = lines[i];
          str2 += line ? `
${indent}${line}` : "\n";
        }
      }
      if (comment) {
        str2 += "\n" + stringifyComment.indentComment(commentString(comment), indent);
        if (onComment)
          onComment();
      } else if (chompKeep && onChompKeep)
        onChompKeep();
      return str2;
    }
    function stringifyFlowCollection({ items }, ctx, { flowChars, itemIndent }) {
      const { indent, indentStep, flowCollectionPadding: fcPadding, options: { commentString } } = ctx;
      itemIndent += indentStep;
      const itemCtx = Object.assign({}, ctx, {
        indent: itemIndent,
        inFlow: true,
        type: null
      });
      let reqNewline = false;
      let linesAtValue = 0;
      const lines = [];
      for (let i = 0; i < items.length; ++i) {
        const item = items[i];
        let comment = null;
        if (identity.isNode(item)) {
          if (item.spaceBefore)
            lines.push("");
          addCommentBefore(ctx, lines, item.commentBefore, false);
          if (item.comment)
            comment = item.comment;
        } else if (identity.isPair(item)) {
          const ik = identity.isNode(item.key) ? item.key : null;
          if (ik) {
            if (ik.spaceBefore)
              lines.push("");
            addCommentBefore(ctx, lines, ik.commentBefore, false);
            if (ik.comment)
              reqNewline = true;
          }
          const iv = identity.isNode(item.value) ? item.value : null;
          if (iv) {
            if (iv.comment)
              comment = iv.comment;
            if (iv.commentBefore)
              reqNewline = true;
          } else if (item.value == null && ik?.comment) {
            comment = ik.comment;
          }
        }
        if (comment)
          reqNewline = true;
        let str2 = stringify.stringify(item, itemCtx, () => comment = null);
        reqNewline || (reqNewline = lines.length > linesAtValue || str2.includes("\n"));
        if (i < items.length - 1) {
          str2 += ",";
        } else if (ctx.options.trailingComma) {
          if (ctx.options.lineWidth > 0) {
            reqNewline || (reqNewline = lines.reduce((sum, line) => sum + line.length + 2, 2) + (str2.length + 2) > ctx.options.lineWidth);
          }
          if (reqNewline) {
            str2 += ",";
          }
        }
        if (comment)
          str2 += stringifyComment.lineComment(str2, itemIndent, commentString(comment));
        lines.push(str2);
        linesAtValue = lines.length;
      }
      const { start, end } = flowChars;
      if (lines.length === 0) {
        return start + end;
      } else {
        if (!reqNewline) {
          const len = lines.reduce((sum, line) => sum + line.length + 2, 2);
          reqNewline = ctx.options.lineWidth > 0 && len > ctx.options.lineWidth;
        }
        if (reqNewline) {
          let str2 = start;
          for (const line of lines)
            str2 += line ? `
${indentStep}${indent}${line}` : "\n";
          return `${str2}
${indent}${end}`;
        } else {
          return `${start}${fcPadding}${lines.join(" ")}${fcPadding}${end}`;
        }
      }
    }
    function addCommentBefore({ indent, options: { commentString } }, lines, comment, chompKeep) {
      if (comment && chompKeep)
        comment = comment.replace(/^\n+/, "");
      if (comment) {
        const ic = stringifyComment.indentComment(commentString(comment), indent);
        lines.push(ic.trimStart());
      }
    }
    exports.stringifyCollection = stringifyCollection;
  }
});

// node_modules/yaml/dist/nodes/YAMLMap.js
var require_YAMLMap = __commonJS({
  "node_modules/yaml/dist/nodes/YAMLMap.js"(exports) {
    "use strict";
    var stringifyCollection = require_stringifyCollection();
    var addPairToJSMap = require_addPairToJSMap();
    var Collection = require_Collection();
    var identity = require_identity();
    var Pair = require_Pair();
    var Scalar = require_Scalar();
    function findPair(items, key) {
      const k = identity.isScalar(key) ? key.value : key;
      for (const it of items) {
        if (identity.isPair(it)) {
          if (it.key === key || it.key === k)
            return it;
          if (identity.isScalar(it.key) && it.key.value === k)
            return it;
        }
      }
      return void 0;
    }
    var YAMLMap = class extends Collection.Collection {
      static get tagName() {
        return "tag:yaml.org,2002:map";
      }
      constructor(schema) {
        super(identity.MAP, schema);
        this.items = [];
      }
      /**
       * A generic collection parsing method that can be extended
       * to other node classes that inherit from YAMLMap
       */
      static from(schema, obj, ctx) {
        const { keepUndefined, replacer } = ctx;
        const map = new this(schema);
        const add = (key, value) => {
          if (typeof replacer === "function")
            value = replacer.call(obj, key, value);
          else if (Array.isArray(replacer) && !replacer.includes(key))
            return;
          if (value !== void 0 || keepUndefined)
            map.items.push(Pair.createPair(key, value, ctx));
        };
        if (obj instanceof Map) {
          for (const [key, value] of obj)
            add(key, value);
        } else if (obj && typeof obj === "object") {
          for (const key of Object.keys(obj))
            add(key, obj[key]);
        }
        if (typeof schema.sortMapEntries === "function") {
          map.items.sort(schema.sortMapEntries);
        }
        return map;
      }
      /**
       * Adds a value to the collection.
       *
       * @param overwrite - If not set `true`, using a key that is already in the
       *   collection will throw. Otherwise, overwrites the previous value.
       */
      add(pair, overwrite) {
        let _pair;
        if (identity.isPair(pair))
          _pair = pair;
        else if (!pair || typeof pair !== "object" || !("key" in pair)) {
          _pair = new Pair.Pair(pair, pair?.value);
        } else
          _pair = new Pair.Pair(pair.key, pair.value);
        const prev = findPair(this.items, _pair.key);
        const sortEntries = this.schema?.sortMapEntries;
        if (prev) {
          if (!overwrite)
            throw new Error(`Key ${_pair.key} already set`);
          if (identity.isScalar(prev.value) && Scalar.isScalarValue(_pair.value))
            prev.value.value = _pair.value;
          else
            prev.value = _pair.value;
        } else if (sortEntries) {
          const i = this.items.findIndex((item) => sortEntries(_pair, item) < 0);
          if (i === -1)
            this.items.push(_pair);
          else
            this.items.splice(i, 0, _pair);
        } else {
          this.items.push(_pair);
        }
      }
      delete(key) {
        const it = findPair(this.items, key);
        if (!it)
          return false;
        const del = this.items.splice(this.items.indexOf(it), 1);
        return del.length > 0;
      }
      get(key, keepScalar) {
        const it = findPair(this.items, key);
        const node = it?.value;
        return (!keepScalar && identity.isScalar(node) ? node.value : node) ?? void 0;
      }
      has(key) {
        return !!findPair(this.items, key);
      }
      set(key, value) {
        this.add(new Pair.Pair(key, value), true);
      }
      /**
       * @param ctx - Conversion context, originally set in Document#toJS()
       * @param {Class} Type - If set, forces the returned collection type
       * @returns Instance of Type, Map, or Object
       */
      toJSON(_, ctx, Type) {
        const map = Type ? new Type() : ctx?.mapAsMap ? /* @__PURE__ */ new Map() : {};
        if (ctx?.onCreate)
          ctx.onCreate(map);
        for (const item of this.items)
          addPairToJSMap.addPairToJSMap(ctx, map, item);
        return map;
      }
      toString(ctx, onComment, onChompKeep) {
        if (!ctx)
          return JSON.stringify(this);
        for (const item of this.items) {
          if (!identity.isPair(item))
            throw new Error(`Map items must all be pairs; found ${JSON.stringify(item)} instead`);
        }
        if (!ctx.allNullValues && this.hasAllNullValues(false))
          ctx = Object.assign({}, ctx, { allNullValues: true });
        return stringifyCollection.stringifyCollection(this, ctx, {
          blockItemPrefix: "",
          flowChars: { start: "{", end: "}" },
          itemIndent: ctx.indent || "",
          onChompKeep,
          onComment
        });
      }
    };
    exports.YAMLMap = YAMLMap;
    exports.findPair = findPair;
  }
});

// node_modules/yaml/dist/schema/common/map.js
var require_map = __commonJS({
  "node_modules/yaml/dist/schema/common/map.js"(exports) {
    "use strict";
    var identity = require_identity();
    var YAMLMap = require_YAMLMap();
    var map = {
      collection: "map",
      default: true,
      nodeClass: YAMLMap.YAMLMap,
      tag: "tag:yaml.org,2002:map",
      resolve(map2, onError) {
        if (!identity.isMap(map2))
          onError("Expected a mapping for this tag");
        return map2;
      },
      createNode: (schema, obj, ctx) => YAMLMap.YAMLMap.from(schema, obj, ctx)
    };
    exports.map = map;
  }
});

// node_modules/yaml/dist/nodes/YAMLSeq.js
var require_YAMLSeq = __commonJS({
  "node_modules/yaml/dist/nodes/YAMLSeq.js"(exports) {
    "use strict";
    var createNode = require_createNode();
    var stringifyCollection = require_stringifyCollection();
    var Collection = require_Collection();
    var identity = require_identity();
    var Scalar = require_Scalar();
    var toJS = require_toJS();
    var YAMLSeq = class extends Collection.Collection {
      static get tagName() {
        return "tag:yaml.org,2002:seq";
      }
      constructor(schema) {
        super(identity.SEQ, schema);
        this.items = [];
      }
      add(value) {
        this.items.push(value);
      }
      /**
       * Removes a value from the collection.
       *
       * `key` must contain a representation of an integer for this to succeed.
       * It may be wrapped in a `Scalar`.
       *
       * @returns `true` if the item was found and removed.
       */
      delete(key) {
        const idx = asItemIndex(key);
        if (typeof idx !== "number")
          return false;
        const del = this.items.splice(idx, 1);
        return del.length > 0;
      }
      get(key, keepScalar) {
        const idx = asItemIndex(key);
        if (typeof idx !== "number")
          return void 0;
        const it = this.items[idx];
        return !keepScalar && identity.isScalar(it) ? it.value : it;
      }
      /**
       * Checks if the collection includes a value with the key `key`.
       *
       * `key` must contain a representation of an integer for this to succeed.
       * It may be wrapped in a `Scalar`.
       */
      has(key) {
        const idx = asItemIndex(key);
        return typeof idx === "number" && idx < this.items.length;
      }
      /**
       * Sets a value in this collection. For `!!set`, `value` needs to be a
       * boolean to add/remove the item from the set.
       *
       * If `key` does not contain a representation of an integer, this will throw.
       * It may be wrapped in a `Scalar`.
       */
      set(key, value) {
        const idx = asItemIndex(key);
        if (typeof idx !== "number")
          throw new Error(`Expected a valid index, not ${key}.`);
        const prev = this.items[idx];
        if (identity.isScalar(prev) && Scalar.isScalarValue(value))
          prev.value = value;
        else
          this.items[idx] = value;
      }
      toJSON(_, ctx) {
        const seq = [];
        if (ctx?.onCreate)
          ctx.onCreate(seq);
        let i = 0;
        for (const item of this.items)
          seq.push(toJS.toJS(item, String(i++), ctx));
        return seq;
      }
      toString(ctx, onComment, onChompKeep) {
        if (!ctx)
          return JSON.stringify(this);
        return stringifyCollection.stringifyCollection(this, ctx, {
          blockItemPrefix: "- ",
          flowChars: { start: "[", end: "]" },
          itemIndent: (ctx.indent || "") + "  ",
          onChompKeep,
          onComment
        });
      }
      static from(schema, obj, ctx) {
        const { replacer } = ctx;
        const seq = new this(schema);
        if (obj && Symbol.iterator in Object(obj)) {
          let i = 0;
          for (let it of obj) {
            if (typeof replacer === "function") {
              const key = obj instanceof Set ? it : String(i++);
              it = replacer.call(obj, key, it);
            }
            seq.items.push(createNode.createNode(it, void 0, ctx));
          }
        }
        return seq;
      }
    };
    function asItemIndex(key) {
      let idx = identity.isScalar(key) ? key.value : key;
      if (idx && typeof idx === "string")
        idx = Number(idx);
      return typeof idx === "number" && Number.isInteger(idx) && idx >= 0 ? idx : null;
    }
    exports.YAMLSeq = YAMLSeq;
  }
});

// node_modules/yaml/dist/schema/common/seq.js
var require_seq = __commonJS({
  "node_modules/yaml/dist/schema/common/seq.js"(exports) {
    "use strict";
    var identity = require_identity();
    var YAMLSeq = require_YAMLSeq();
    var seq = {
      collection: "seq",
      default: true,
      nodeClass: YAMLSeq.YAMLSeq,
      tag: "tag:yaml.org,2002:seq",
      resolve(seq2, onError) {
        if (!identity.isSeq(seq2))
          onError("Expected a sequence for this tag");
        return seq2;
      },
      createNode: (schema, obj, ctx) => YAMLSeq.YAMLSeq.from(schema, obj, ctx)
    };
    exports.seq = seq;
  }
});

// node_modules/yaml/dist/schema/common/string.js
var require_string = __commonJS({
  "node_modules/yaml/dist/schema/common/string.js"(exports) {
    "use strict";
    var stringifyString = require_stringifyString();
    var string = {
      identify: (value) => typeof value === "string",
      default: true,
      tag: "tag:yaml.org,2002:str",
      resolve: (str2) => str2,
      stringify(item, ctx, onComment, onChompKeep) {
        ctx = Object.assign({ actualString: true }, ctx);
        return stringifyString.stringifyString(item, ctx, onComment, onChompKeep);
      }
    };
    exports.string = string;
  }
});

// node_modules/yaml/dist/schema/common/null.js
var require_null = __commonJS({
  "node_modules/yaml/dist/schema/common/null.js"(exports) {
    "use strict";
    var Scalar = require_Scalar();
    var nullTag = {
      identify: (value) => value == null,
      createNode: () => new Scalar.Scalar(null),
      default: true,
      tag: "tag:yaml.org,2002:null",
      test: /^(?:~|[Nn]ull|NULL)?$/,
      resolve: () => new Scalar.Scalar(null),
      stringify: ({ source }, ctx) => typeof source === "string" && nullTag.test.test(source) ? source : ctx.options.nullStr
    };
    exports.nullTag = nullTag;
  }
});

// node_modules/yaml/dist/schema/core/bool.js
var require_bool = __commonJS({
  "node_modules/yaml/dist/schema/core/bool.js"(exports) {
    "use strict";
    var Scalar = require_Scalar();
    var boolTag = {
      identify: (value) => typeof value === "boolean",
      default: true,
      tag: "tag:yaml.org,2002:bool",
      test: /^(?:[Tt]rue|TRUE|[Ff]alse|FALSE)$/,
      resolve: (str2) => new Scalar.Scalar(str2[0] === "t" || str2[0] === "T"),
      stringify({ source, value }, ctx) {
        if (source && boolTag.test.test(source)) {
          const sv = source[0] === "t" || source[0] === "T";
          if (value === sv)
            return source;
        }
        return value ? ctx.options.trueStr : ctx.options.falseStr;
      }
    };
    exports.boolTag = boolTag;
  }
});

// node_modules/yaml/dist/stringify/stringifyNumber.js
var require_stringifyNumber = __commonJS({
  "node_modules/yaml/dist/stringify/stringifyNumber.js"(exports) {
    "use strict";
    function stringifyNumber({ format, minFractionDigits, tag, value }) {
      if (typeof value === "bigint")
        return String(value);
      const num2 = typeof value === "number" ? value : Number(value);
      if (!isFinite(num2))
        return isNaN(num2) ? ".nan" : num2 < 0 ? "-.inf" : ".inf";
      let n = Object.is(value, -0) ? "-0" : JSON.stringify(value);
      if (!format && minFractionDigits && (!tag || tag === "tag:yaml.org,2002:float") && /^-?\d/.test(n) && !n.includes("e")) {
        let i = n.indexOf(".");
        if (i < 0) {
          i = n.length;
          n += ".";
        }
        let d = minFractionDigits - (n.length - i - 1);
        while (d-- > 0)
          n += "0";
      }
      return n;
    }
    exports.stringifyNumber = stringifyNumber;
  }
});

// node_modules/yaml/dist/schema/core/float.js
var require_float = __commonJS({
  "node_modules/yaml/dist/schema/core/float.js"(exports) {
    "use strict";
    var Scalar = require_Scalar();
    var stringifyNumber = require_stringifyNumber();
    var floatNaN = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      test: /^(?:[-+]?\.(?:inf|Inf|INF)|\.nan|\.NaN|\.NAN)$/,
      resolve: (str2) => str2.slice(-3).toLowerCase() === "nan" ? NaN : str2[0] === "-" ? Number.NEGATIVE_INFINITY : Number.POSITIVE_INFINITY,
      stringify: stringifyNumber.stringifyNumber
    };
    var floatExp = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      format: "EXP",
      test: /^[-+]?(?:\.[0-9]+|[0-9]+(?:\.[0-9]*)?)[eE][-+]?[0-9]+$/,
      resolve: (str2) => parseFloat(str2),
      stringify(node) {
        const num2 = Number(node.value);
        return isFinite(num2) ? num2.toExponential() : stringifyNumber.stringifyNumber(node);
      }
    };
    var float = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      test: /^[-+]?(?:\.[0-9]+|[0-9]+\.[0-9]*)$/,
      resolve(str2) {
        const node = new Scalar.Scalar(parseFloat(str2));
        const dot = str2.indexOf(".");
        if (dot !== -1 && str2[str2.length - 1] === "0")
          node.minFractionDigits = str2.length - dot - 1;
        return node;
      },
      stringify: stringifyNumber.stringifyNumber
    };
    exports.float = float;
    exports.floatExp = floatExp;
    exports.floatNaN = floatNaN;
  }
});

// node_modules/yaml/dist/schema/core/int.js
var require_int = __commonJS({
  "node_modules/yaml/dist/schema/core/int.js"(exports) {
    "use strict";
    var stringifyNumber = require_stringifyNumber();
    var intIdentify = (value) => typeof value === "bigint" || Number.isInteger(value);
    var intResolve = (str2, offset, radix, { intAsBigInt }) => intAsBigInt ? BigInt(str2) : parseInt(str2.substring(offset), radix);
    function intStringify(node, radix, prefix) {
      const { value } = node;
      if (intIdentify(value) && value >= 0)
        return prefix + value.toString(radix);
      return stringifyNumber.stringifyNumber(node);
    }
    var intOct = {
      identify: (value) => intIdentify(value) && value >= 0,
      default: true,
      tag: "tag:yaml.org,2002:int",
      format: "OCT",
      test: /^0o[0-7]+$/,
      resolve: (str2, _onError, opt) => intResolve(str2, 2, 8, opt),
      stringify: (node) => intStringify(node, 8, "0o")
    };
    var int = {
      identify: intIdentify,
      default: true,
      tag: "tag:yaml.org,2002:int",
      test: /^[-+]?[0-9]+$/,
      resolve: (str2, _onError, opt) => intResolve(str2, 0, 10, opt),
      stringify: stringifyNumber.stringifyNumber
    };
    var intHex = {
      identify: (value) => intIdentify(value) && value >= 0,
      default: true,
      tag: "tag:yaml.org,2002:int",
      format: "HEX",
      test: /^0x[0-9a-fA-F]+$/,
      resolve: (str2, _onError, opt) => intResolve(str2, 2, 16, opt),
      stringify: (node) => intStringify(node, 16, "0x")
    };
    exports.int = int;
    exports.intHex = intHex;
    exports.intOct = intOct;
  }
});

// node_modules/yaml/dist/schema/core/schema.js
var require_schema = __commonJS({
  "node_modules/yaml/dist/schema/core/schema.js"(exports) {
    "use strict";
    var map = require_map();
    var _null = require_null();
    var seq = require_seq();
    var string = require_string();
    var bool = require_bool();
    var float = require_float();
    var int = require_int();
    var schema = [
      map.map,
      seq.seq,
      string.string,
      _null.nullTag,
      bool.boolTag,
      int.intOct,
      int.int,
      int.intHex,
      float.floatNaN,
      float.floatExp,
      float.float
    ];
    exports.schema = schema;
  }
});

// node_modules/yaml/dist/schema/json/schema.js
var require_schema2 = __commonJS({
  "node_modules/yaml/dist/schema/json/schema.js"(exports) {
    "use strict";
    var Scalar = require_Scalar();
    var map = require_map();
    var seq = require_seq();
    function intIdentify(value) {
      return typeof value === "bigint" || Number.isInteger(value);
    }
    var stringifyJSON = ({ value }) => JSON.stringify(value);
    var jsonScalars = [
      {
        identify: (value) => typeof value === "string",
        default: true,
        tag: "tag:yaml.org,2002:str",
        resolve: (str2) => str2,
        stringify: stringifyJSON
      },
      {
        identify: (value) => value == null,
        createNode: () => new Scalar.Scalar(null),
        default: true,
        tag: "tag:yaml.org,2002:null",
        test: /^null$/,
        resolve: () => null,
        stringify: stringifyJSON
      },
      {
        identify: (value) => typeof value === "boolean",
        default: true,
        tag: "tag:yaml.org,2002:bool",
        test: /^true$|^false$/,
        resolve: (str2) => str2 === "true",
        stringify: stringifyJSON
      },
      {
        identify: intIdentify,
        default: true,
        tag: "tag:yaml.org,2002:int",
        test: /^-?(?:0|[1-9][0-9]*)$/,
        resolve: (str2, _onError, { intAsBigInt }) => intAsBigInt ? BigInt(str2) : parseInt(str2, 10),
        stringify: ({ value }) => intIdentify(value) ? value.toString() : JSON.stringify(value)
      },
      {
        identify: (value) => typeof value === "number",
        default: true,
        tag: "tag:yaml.org,2002:float",
        test: /^-?(?:0|[1-9][0-9]*)(?:\.[0-9]*)?(?:[eE][-+]?[0-9]+)?$/,
        resolve: (str2) => parseFloat(str2),
        stringify: stringifyJSON
      }
    ];
    var jsonError = {
      default: true,
      tag: "",
      test: /^/,
      resolve(str2, onError) {
        onError(`Unresolved plain scalar ${JSON.stringify(str2)}`);
        return str2;
      }
    };
    var schema = [map.map, seq.seq].concat(jsonScalars, jsonError);
    exports.schema = schema;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/binary.js
var require_binary = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/binary.js"(exports) {
    "use strict";
    var node_buffer = __require("buffer");
    var Scalar = require_Scalar();
    var stringifyString = require_stringifyString();
    var binary = {
      identify: (value) => value instanceof Uint8Array,
      // Buffer inherits from Uint8Array
      default: false,
      tag: "tag:yaml.org,2002:binary",
      /**
       * Returns a Buffer in node and an Uint8Array in browsers
       *
       * To use the resulting buffer as an image, you'll want to do something like:
       *
       *   const blob = new Blob([buffer], { type: 'image/jpeg' })
       *   document.querySelector('#photo').src = URL.createObjectURL(blob)
       */
      resolve(src, onError) {
        if (typeof node_buffer.Buffer === "function") {
          return node_buffer.Buffer.from(src, "base64");
        } else if (typeof atob === "function") {
          const str2 = atob(src.replace(/[\n\r]/g, ""));
          const buffer = new Uint8Array(str2.length);
          for (let i = 0; i < str2.length; ++i)
            buffer[i] = str2.charCodeAt(i);
          return buffer;
        } else {
          onError("This environment does not support reading binary tags; either Buffer or atob is required");
          return src;
        }
      },
      stringify({ comment, type, value }, ctx, onComment, onChompKeep) {
        if (!value)
          return "";
        const buf = value;
        let str2;
        if (typeof node_buffer.Buffer === "function") {
          str2 = buf instanceof node_buffer.Buffer ? buf.toString("base64") : node_buffer.Buffer.from(buf.buffer).toString("base64");
        } else if (typeof btoa === "function") {
          let s = "";
          for (let i = 0; i < buf.length; ++i)
            s += String.fromCharCode(buf[i]);
          str2 = btoa(s);
        } else {
          throw new Error("This environment does not support writing binary tags; either Buffer or btoa is required");
        }
        type ?? (type = Scalar.Scalar.BLOCK_LITERAL);
        if (type !== Scalar.Scalar.QUOTE_DOUBLE) {
          const lineWidth = Math.max(ctx.options.lineWidth - ctx.indent.length, ctx.options.minContentWidth);
          const n = Math.ceil(str2.length / lineWidth);
          const lines = new Array(n);
          for (let i = 0, o = 0; i < n; ++i, o += lineWidth) {
            lines[i] = str2.substr(o, lineWidth);
          }
          str2 = lines.join(type === Scalar.Scalar.BLOCK_LITERAL ? "\n" : " ");
        }
        return stringifyString.stringifyString({ comment, type, value: str2 }, ctx, onComment, onChompKeep);
      }
    };
    exports.binary = binary;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/pairs.js
var require_pairs = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/pairs.js"(exports) {
    "use strict";
    var identity = require_identity();
    var Pair = require_Pair();
    var Scalar = require_Scalar();
    var YAMLSeq = require_YAMLSeq();
    function resolvePairs(seq, onError) {
      if (identity.isSeq(seq)) {
        for (let i = 0; i < seq.items.length; ++i) {
          let item = seq.items[i];
          if (identity.isPair(item))
            continue;
          else if (identity.isMap(item)) {
            if (item.items.length > 1)
              onError("Each pair must have its own sequence indicator");
            const pair = item.items[0] || new Pair.Pair(new Scalar.Scalar(null));
            if (item.commentBefore)
              pair.key.commentBefore = pair.key.commentBefore ? `${item.commentBefore}
${pair.key.commentBefore}` : item.commentBefore;
            if (item.comment) {
              const cn = pair.value ?? pair.key;
              cn.comment = cn.comment ? `${item.comment}
${cn.comment}` : item.comment;
            }
            item = pair;
          }
          seq.items[i] = identity.isPair(item) ? item : new Pair.Pair(item);
        }
      } else
        onError("Expected a sequence for this tag");
      return seq;
    }
    function createPairs(schema, iterable, ctx) {
      const { replacer } = ctx;
      const pairs2 = new YAMLSeq.YAMLSeq(schema);
      pairs2.tag = "tag:yaml.org,2002:pairs";
      let i = 0;
      if (iterable && Symbol.iterator in Object(iterable))
        for (let it of iterable) {
          if (typeof replacer === "function")
            it = replacer.call(iterable, String(i++), it);
          let key, value;
          if (Array.isArray(it)) {
            if (it.length === 2) {
              key = it[0];
              value = it[1];
            } else
              throw new TypeError(`Expected [key, value] tuple: ${it}`);
          } else if (it && it instanceof Object) {
            const keys = Object.keys(it);
            if (keys.length === 1) {
              key = keys[0];
              value = it[key];
            } else {
              throw new TypeError(`Expected tuple with one key, not ${keys.length} keys`);
            }
          } else {
            key = it;
          }
          pairs2.items.push(Pair.createPair(key, value, ctx));
        }
      return pairs2;
    }
    var pairs = {
      collection: "seq",
      default: false,
      tag: "tag:yaml.org,2002:pairs",
      resolve: resolvePairs,
      createNode: createPairs
    };
    exports.createPairs = createPairs;
    exports.pairs = pairs;
    exports.resolvePairs = resolvePairs;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/omap.js
var require_omap = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/omap.js"(exports) {
    "use strict";
    var identity = require_identity();
    var toJS = require_toJS();
    var YAMLMap = require_YAMLMap();
    var YAMLSeq = require_YAMLSeq();
    var pairs = require_pairs();
    var YAMLOMap = class _YAMLOMap extends YAMLSeq.YAMLSeq {
      constructor() {
        super();
        this.add = YAMLMap.YAMLMap.prototype.add.bind(this);
        this.delete = YAMLMap.YAMLMap.prototype.delete.bind(this);
        this.get = YAMLMap.YAMLMap.prototype.get.bind(this);
        this.has = YAMLMap.YAMLMap.prototype.has.bind(this);
        this.set = YAMLMap.YAMLMap.prototype.set.bind(this);
        this.tag = _YAMLOMap.tag;
      }
      /**
       * If `ctx` is given, the return type is actually `Map<unknown, unknown>`,
       * but TypeScript won't allow widening the signature of a child method.
       */
      toJSON(_, ctx) {
        if (!ctx)
          return super.toJSON(_);
        const map = /* @__PURE__ */ new Map();
        if (ctx?.onCreate)
          ctx.onCreate(map);
        for (const pair of this.items) {
          let key, value;
          if (identity.isPair(pair)) {
            key = toJS.toJS(pair.key, "", ctx);
            value = toJS.toJS(pair.value, key, ctx);
          } else {
            key = toJS.toJS(pair, "", ctx);
          }
          if (map.has(key))
            throw new Error("Ordered maps must not include duplicate keys");
          map.set(key, value);
        }
        return map;
      }
      static from(schema, iterable, ctx) {
        const pairs$1 = pairs.createPairs(schema, iterable, ctx);
        const omap2 = new this();
        omap2.items = pairs$1.items;
        return omap2;
      }
    };
    YAMLOMap.tag = "tag:yaml.org,2002:omap";
    var omap = {
      collection: "seq",
      identify: (value) => value instanceof Map,
      nodeClass: YAMLOMap,
      default: false,
      tag: "tag:yaml.org,2002:omap",
      resolve(seq, onError) {
        const pairs$1 = pairs.resolvePairs(seq, onError);
        const seenKeys = [];
        for (const { key } of pairs$1.items) {
          if (identity.isScalar(key)) {
            if (seenKeys.includes(key.value)) {
              onError(`Ordered maps must not include duplicate keys: ${key.value}`);
            } else {
              seenKeys.push(key.value);
            }
          }
        }
        return Object.assign(new YAMLOMap(), pairs$1);
      },
      createNode: (schema, iterable, ctx) => YAMLOMap.from(schema, iterable, ctx)
    };
    exports.YAMLOMap = YAMLOMap;
    exports.omap = omap;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/bool.js
var require_bool2 = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/bool.js"(exports) {
    "use strict";
    var Scalar = require_Scalar();
    function boolStringify({ value, source }, ctx) {
      const boolObj = value ? trueTag : falseTag;
      if (source && boolObj.test.test(source))
        return source;
      return value ? ctx.options.trueStr : ctx.options.falseStr;
    }
    var trueTag = {
      identify: (value) => value === true,
      default: true,
      tag: "tag:yaml.org,2002:bool",
      test: /^(?:Y|y|[Yy]es|YES|[Tt]rue|TRUE|[Oo]n|ON)$/,
      resolve: () => new Scalar.Scalar(true),
      stringify: boolStringify
    };
    var falseTag = {
      identify: (value) => value === false,
      default: true,
      tag: "tag:yaml.org,2002:bool",
      test: /^(?:N|n|[Nn]o|NO|[Ff]alse|FALSE|[Oo]ff|OFF)$/,
      resolve: () => new Scalar.Scalar(false),
      stringify: boolStringify
    };
    exports.falseTag = falseTag;
    exports.trueTag = trueTag;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/float.js
var require_float2 = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/float.js"(exports) {
    "use strict";
    var Scalar = require_Scalar();
    var stringifyNumber = require_stringifyNumber();
    var floatNaN = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      test: /^(?:[-+]?\.(?:inf|Inf|INF)|\.nan|\.NaN|\.NAN)$/,
      resolve: (str2) => str2.slice(-3).toLowerCase() === "nan" ? NaN : str2[0] === "-" ? Number.NEGATIVE_INFINITY : Number.POSITIVE_INFINITY,
      stringify: stringifyNumber.stringifyNumber
    };
    var floatExp = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      format: "EXP",
      test: /^[-+]?(?:[0-9][0-9_]*)?(?:\.[0-9_]*)?[eE][-+]?[0-9]+$/,
      resolve: (str2) => parseFloat(str2.replace(/_/g, "")),
      stringify(node) {
        const num2 = Number(node.value);
        return isFinite(num2) ? num2.toExponential() : stringifyNumber.stringifyNumber(node);
      }
    };
    var float = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      test: /^[-+]?(?:[0-9][0-9_]*)?\.[0-9_]*$/,
      resolve(str2) {
        const node = new Scalar.Scalar(parseFloat(str2.replace(/_/g, "")));
        const dot = str2.indexOf(".");
        if (dot !== -1) {
          const f = str2.substring(dot + 1).replace(/_/g, "");
          if (f[f.length - 1] === "0")
            node.minFractionDigits = f.length;
        }
        return node;
      },
      stringify: stringifyNumber.stringifyNumber
    };
    exports.float = float;
    exports.floatExp = floatExp;
    exports.floatNaN = floatNaN;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/int.js
var require_int2 = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/int.js"(exports) {
    "use strict";
    var stringifyNumber = require_stringifyNumber();
    var intIdentify = (value) => typeof value === "bigint" || Number.isInteger(value);
    function intResolve(str2, offset, radix, { intAsBigInt }) {
      const sign = str2[0];
      if (sign === "-" || sign === "+")
        offset += 1;
      str2 = str2.substring(offset).replace(/_/g, "");
      if (intAsBigInt) {
        switch (radix) {
          case 2:
            str2 = `0b${str2}`;
            break;
          case 8:
            str2 = `0o${str2}`;
            break;
          case 16:
            str2 = `0x${str2}`;
            break;
        }
        const n2 = BigInt(str2);
        return sign === "-" ? BigInt(-1) * n2 : n2;
      }
      const n = parseInt(str2, radix);
      return sign === "-" ? -1 * n : n;
    }
    function intStringify(node, radix, prefix) {
      const { value } = node;
      if (intIdentify(value)) {
        const str2 = value.toString(radix);
        return value < 0 ? "-" + prefix + str2.substr(1) : prefix + str2;
      }
      return stringifyNumber.stringifyNumber(node);
    }
    var intBin = {
      identify: intIdentify,
      default: true,
      tag: "tag:yaml.org,2002:int",
      format: "BIN",
      test: /^[-+]?0b[0-1_]+$/,
      resolve: (str2, _onError, opt) => intResolve(str2, 2, 2, opt),
      stringify: (node) => intStringify(node, 2, "0b")
    };
    var intOct = {
      identify: intIdentify,
      default: true,
      tag: "tag:yaml.org,2002:int",
      format: "OCT",
      test: /^[-+]?0[0-7_]+$/,
      resolve: (str2, _onError, opt) => intResolve(str2, 1, 8, opt),
      stringify: (node) => intStringify(node, 8, "0")
    };
    var int = {
      identify: intIdentify,
      default: true,
      tag: "tag:yaml.org,2002:int",
      test: /^[-+]?[0-9][0-9_]*$/,
      resolve: (str2, _onError, opt) => intResolve(str2, 0, 10, opt),
      stringify: stringifyNumber.stringifyNumber
    };
    var intHex = {
      identify: intIdentify,
      default: true,
      tag: "tag:yaml.org,2002:int",
      format: "HEX",
      test: /^[-+]?0x[0-9a-fA-F_]+$/,
      resolve: (str2, _onError, opt) => intResolve(str2, 2, 16, opt),
      stringify: (node) => intStringify(node, 16, "0x")
    };
    exports.int = int;
    exports.intBin = intBin;
    exports.intHex = intHex;
    exports.intOct = intOct;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/set.js
var require_set = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/set.js"(exports) {
    "use strict";
    var identity = require_identity();
    var Pair = require_Pair();
    var YAMLMap = require_YAMLMap();
    var YAMLSet = class _YAMLSet extends YAMLMap.YAMLMap {
      constructor(schema) {
        super(schema);
        this.tag = _YAMLSet.tag;
      }
      add(key) {
        let pair;
        if (identity.isPair(key))
          pair = key;
        else if (key && typeof key === "object" && "key" in key && "value" in key && key.value === null)
          pair = new Pair.Pair(key.key, null);
        else
          pair = new Pair.Pair(key, null);
        const prev = YAMLMap.findPair(this.items, pair.key);
        if (!prev)
          this.items.push(pair);
      }
      /**
       * If `keepPair` is `true`, returns the Pair matching `key`.
       * Otherwise, returns the value of that Pair's key.
       */
      get(key, keepPair) {
        const pair = YAMLMap.findPair(this.items, key);
        return !keepPair && identity.isPair(pair) ? identity.isScalar(pair.key) ? pair.key.value : pair.key : pair;
      }
      set(key, value) {
        if (typeof value !== "boolean")
          throw new Error(`Expected boolean value for set(key, value) in a YAML set, not ${typeof value}`);
        const prev = YAMLMap.findPair(this.items, key);
        if (prev && !value) {
          this.items.splice(this.items.indexOf(prev), 1);
        } else if (!prev && value) {
          this.items.push(new Pair.Pair(key));
        }
      }
      toJSON(_, ctx) {
        return super.toJSON(_, ctx, Set);
      }
      toString(ctx, onComment, onChompKeep) {
        if (!ctx)
          return JSON.stringify(this);
        if (this.hasAllNullValues(true))
          return super.toString(Object.assign({}, ctx, { allNullValues: true }), onComment, onChompKeep);
        else
          throw new Error("Set items must all have null values");
      }
      static from(schema, iterable, ctx) {
        const { replacer } = ctx;
        const set2 = new this(schema);
        if (iterable && Symbol.iterator in Object(iterable))
          for (let value of iterable) {
            if (typeof replacer === "function")
              value = replacer.call(iterable, value, value);
            set2.items.push(Pair.createPair(value, null, ctx));
          }
        return set2;
      }
    };
    YAMLSet.tag = "tag:yaml.org,2002:set";
    var set = {
      collection: "map",
      identify: (value) => value instanceof Set,
      nodeClass: YAMLSet,
      default: false,
      tag: "tag:yaml.org,2002:set",
      createNode: (schema, iterable, ctx) => YAMLSet.from(schema, iterable, ctx),
      resolve(map, onError) {
        if (identity.isMap(map)) {
          if (map.hasAllNullValues(true))
            return Object.assign(new YAMLSet(), map);
          else
            onError("Set items must all have null values");
        } else
          onError("Expected a mapping for this tag");
        return map;
      }
    };
    exports.YAMLSet = YAMLSet;
    exports.set = set;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/timestamp.js
var require_timestamp = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/timestamp.js"(exports) {
    "use strict";
    var stringifyNumber = require_stringifyNumber();
    function parseSexagesimal(str2, asBigInt) {
      const sign = str2[0];
      const parts = sign === "-" || sign === "+" ? str2.substring(1) : str2;
      const num2 = (n) => asBigInt ? BigInt(n) : Number(n);
      const res = parts.replace(/_/g, "").split(":").reduce((res2, p) => res2 * num2(60) + num2(p), num2(0));
      return sign === "-" ? num2(-1) * res : res;
    }
    function stringifySexagesimal(node) {
      let { value } = node;
      let num2 = (n) => n;
      if (typeof value === "bigint")
        num2 = (n) => BigInt(n);
      else if (isNaN(value) || !isFinite(value))
        return stringifyNumber.stringifyNumber(node);
      let sign = "";
      if (value < 0) {
        sign = "-";
        value *= num2(-1);
      }
      const _60 = num2(60);
      const parts = [value % _60];
      if (value < 60) {
        parts.unshift(0);
      } else {
        value = (value - parts[0]) / _60;
        parts.unshift(value % _60);
        if (value >= 60) {
          value = (value - parts[0]) / _60;
          parts.unshift(value);
        }
      }
      return sign + parts.map((n) => String(n).padStart(2, "0")).join(":").replace(/000000\d*$/, "");
    }
    var intTime = {
      identify: (value) => typeof value === "bigint" || Number.isInteger(value),
      default: true,
      tag: "tag:yaml.org,2002:int",
      format: "TIME",
      test: /^[-+]?[0-9][0-9_]*(?::[0-5]?[0-9])+$/,
      resolve: (str2, _onError, { intAsBigInt }) => parseSexagesimal(str2, intAsBigInt),
      stringify: stringifySexagesimal
    };
    var floatTime = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      format: "TIME",
      test: /^[-+]?[0-9][0-9_]*(?::[0-5]?[0-9])+\.[0-9_]*$/,
      resolve: (str2) => parseSexagesimal(str2, false),
      stringify: stringifySexagesimal
    };
    var timestamp = {
      identify: (value) => value instanceof Date,
      default: true,
      tag: "tag:yaml.org,2002:timestamp",
      // If the time zone is omitted, the timestamp is assumed to be specified in UTC. The time part
      // may be omitted altogether, resulting in a date format. In such a case, the time part is
      // assumed to be 00:00:00Z (start of day, UTC).
      test: RegExp("^([0-9]{4})-([0-9]{1,2})-([0-9]{1,2})(?:(?:t|T|[ \\t]+)([0-9]{1,2}):([0-9]{1,2}):([0-9]{1,2}(\\.[0-9]+)?)(?:[ \\t]*(Z|[-+][012]?[0-9](?::[0-9]{2})?))?)?$"),
      resolve(str2) {
        const match = str2.match(timestamp.test);
        if (!match)
          throw new Error("!!timestamp expects a date, starting with yyyy-mm-dd");
        const [, year, month, day, hour, minute, second] = match.map(Number);
        const millisec = match[7] ? Number((match[7] + "00").substr(1, 3)) : 0;
        let date = Date.UTC(year, month - 1, day, hour || 0, minute || 0, second || 0, millisec);
        const tz = match[8];
        if (tz && tz !== "Z") {
          let d = parseSexagesimal(tz, false);
          if (Math.abs(d) < 30)
            d *= 60;
          date -= 6e4 * d;
        }
        return new Date(date);
      },
      stringify: ({ value }) => value?.toISOString().replace(/(T00:00:00)?\.000Z$/, "") ?? ""
    };
    exports.floatTime = floatTime;
    exports.intTime = intTime;
    exports.timestamp = timestamp;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/schema.js
var require_schema3 = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/schema.js"(exports) {
    "use strict";
    var map = require_map();
    var _null = require_null();
    var seq = require_seq();
    var string = require_string();
    var binary = require_binary();
    var bool = require_bool2();
    var float = require_float2();
    var int = require_int2();
    var merge = require_merge();
    var omap = require_omap();
    var pairs = require_pairs();
    var set = require_set();
    var timestamp = require_timestamp();
    var schema = [
      map.map,
      seq.seq,
      string.string,
      _null.nullTag,
      bool.trueTag,
      bool.falseTag,
      int.intBin,
      int.intOct,
      int.int,
      int.intHex,
      float.floatNaN,
      float.floatExp,
      float.float,
      binary.binary,
      merge.merge,
      omap.omap,
      pairs.pairs,
      set.set,
      timestamp.intTime,
      timestamp.floatTime,
      timestamp.timestamp
    ];
    exports.schema = schema;
  }
});

// node_modules/yaml/dist/schema/tags.js
var require_tags = __commonJS({
  "node_modules/yaml/dist/schema/tags.js"(exports) {
    "use strict";
    var map = require_map();
    var _null = require_null();
    var seq = require_seq();
    var string = require_string();
    var bool = require_bool();
    var float = require_float();
    var int = require_int();
    var schema = require_schema();
    var schema$1 = require_schema2();
    var binary = require_binary();
    var merge = require_merge();
    var omap = require_omap();
    var pairs = require_pairs();
    var schema$2 = require_schema3();
    var set = require_set();
    var timestamp = require_timestamp();
    var schemas = /* @__PURE__ */ new Map([
      ["core", schema.schema],
      ["failsafe", [map.map, seq.seq, string.string]],
      ["json", schema$1.schema],
      ["yaml11", schema$2.schema],
      ["yaml-1.1", schema$2.schema]
    ]);
    var tagsByName = {
      binary: binary.binary,
      bool: bool.boolTag,
      float: float.float,
      floatExp: float.floatExp,
      floatNaN: float.floatNaN,
      floatTime: timestamp.floatTime,
      int: int.int,
      intHex: int.intHex,
      intOct: int.intOct,
      intTime: timestamp.intTime,
      map: map.map,
      merge: merge.merge,
      null: _null.nullTag,
      omap: omap.omap,
      pairs: pairs.pairs,
      seq: seq.seq,
      set: set.set,
      timestamp: timestamp.timestamp
    };
    var coreKnownTags = {
      "tag:yaml.org,2002:binary": binary.binary,
      "tag:yaml.org,2002:merge": merge.merge,
      "tag:yaml.org,2002:omap": omap.omap,
      "tag:yaml.org,2002:pairs": pairs.pairs,
      "tag:yaml.org,2002:set": set.set,
      "tag:yaml.org,2002:timestamp": timestamp.timestamp
    };
    function getTags(customTags, schemaName, addMergeTag) {
      const schemaTags = schemas.get(schemaName);
      if (schemaTags && !customTags) {
        return addMergeTag && !schemaTags.includes(merge.merge) ? schemaTags.concat(merge.merge) : schemaTags.slice();
      }
      let tags = schemaTags;
      if (!tags) {
        if (Array.isArray(customTags))
          tags = [];
        else {
          const keys = Array.from(schemas.keys()).filter((key) => key !== "yaml11").map((key) => JSON.stringify(key)).join(", ");
          throw new Error(`Unknown schema "${schemaName}"; use one of ${keys} or define customTags array`);
        }
      }
      if (Array.isArray(customTags)) {
        for (const tag of customTags)
          tags = tags.concat(tag);
      } else if (typeof customTags === "function") {
        tags = customTags(tags.slice());
      }
      if (addMergeTag)
        tags = tags.concat(merge.merge);
      return tags.reduce((tags2, tag) => {
        const tagObj = typeof tag === "string" ? tagsByName[tag] : tag;
        if (!tagObj) {
          const tagName = JSON.stringify(tag);
          const keys = Object.keys(tagsByName).map((key) => JSON.stringify(key)).join(", ");
          throw new Error(`Unknown custom tag ${tagName}; use one of ${keys}`);
        }
        if (!tags2.includes(tagObj))
          tags2.push(tagObj);
        return tags2;
      }, []);
    }
    exports.coreKnownTags = coreKnownTags;
    exports.getTags = getTags;
  }
});

// node_modules/yaml/dist/schema/Schema.js
var require_Schema = __commonJS({
  "node_modules/yaml/dist/schema/Schema.js"(exports) {
    "use strict";
    var identity = require_identity();
    var map = require_map();
    var seq = require_seq();
    var string = require_string();
    var tags = require_tags();
    var sortMapEntriesByKey = (a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
    var Schema = class _Schema {
      constructor({ compat, customTags, merge, resolveKnownTags, schema, sortMapEntries, toStringDefaults }) {
        this.compat = Array.isArray(compat) ? tags.getTags(compat, "compat") : compat ? tags.getTags(null, compat) : null;
        this.name = typeof schema === "string" && schema || "core";
        this.knownTags = resolveKnownTags ? tags.coreKnownTags : {};
        this.tags = tags.getTags(customTags, this.name, merge);
        this.toStringOptions = toStringDefaults ?? null;
        Object.defineProperty(this, identity.MAP, { value: map.map });
        Object.defineProperty(this, identity.SCALAR, { value: string.string });
        Object.defineProperty(this, identity.SEQ, { value: seq.seq });
        this.sortMapEntries = typeof sortMapEntries === "function" ? sortMapEntries : sortMapEntries === true ? sortMapEntriesByKey : null;
      }
      clone() {
        const copy = Object.create(_Schema.prototype, Object.getOwnPropertyDescriptors(this));
        copy.tags = this.tags.slice();
        return copy;
      }
    };
    exports.Schema = Schema;
  }
});

// node_modules/yaml/dist/stringify/stringifyDocument.js
var require_stringifyDocument = __commonJS({
  "node_modules/yaml/dist/stringify/stringifyDocument.js"(exports) {
    "use strict";
    var identity = require_identity();
    var stringify = require_stringify();
    var stringifyComment = require_stringifyComment();
    function stringifyDocument(doc, options) {
      const lines = [];
      let hasDirectives = options.directives === true;
      if (options.directives !== false && doc.directives) {
        const dir = doc.directives.toString(doc);
        if (dir) {
          lines.push(dir);
          hasDirectives = true;
        } else if (doc.directives.docStart)
          hasDirectives = true;
      }
      if (hasDirectives)
        lines.push("---");
      const ctx = stringify.createStringifyContext(doc, options);
      const { commentString } = ctx.options;
      if (doc.commentBefore) {
        if (lines.length !== 1)
          lines.unshift("");
        const cs = commentString(doc.commentBefore);
        lines.unshift(stringifyComment.indentComment(cs, ""));
      }
      let chompKeep = false;
      let contentComment = null;
      if (doc.contents) {
        if (identity.isNode(doc.contents)) {
          if (doc.contents.spaceBefore && hasDirectives)
            lines.push("");
          if (doc.contents.commentBefore) {
            const cs = commentString(doc.contents.commentBefore);
            lines.push(stringifyComment.indentComment(cs, ""));
          }
          ctx.forceBlockIndent = !!doc.comment;
          contentComment = doc.contents.comment;
        }
        const onChompKeep = contentComment ? void 0 : () => chompKeep = true;
        let body = stringify.stringify(doc.contents, ctx, () => contentComment = null, onChompKeep);
        if (contentComment)
          body += stringifyComment.lineComment(body, "", commentString(contentComment));
        if ((body[0] === "|" || body[0] === ">") && lines[lines.length - 1] === "---") {
          lines[lines.length - 1] = `--- ${body}`;
        } else
          lines.push(body);
      } else {
        lines.push(stringify.stringify(doc.contents, ctx));
      }
      if (doc.directives?.docEnd) {
        if (doc.comment) {
          const cs = commentString(doc.comment);
          if (cs.includes("\n")) {
            lines.push("...");
            lines.push(stringifyComment.indentComment(cs, ""));
          } else {
            lines.push(`... ${cs}`);
          }
        } else {
          lines.push("...");
        }
      } else {
        let dc = doc.comment;
        if (dc && chompKeep)
          dc = dc.replace(/^\n+/, "");
        if (dc) {
          if ((!chompKeep || contentComment) && lines[lines.length - 1] !== "")
            lines.push("");
          lines.push(stringifyComment.indentComment(commentString(dc), ""));
        }
      }
      return lines.join("\n") + "\n";
    }
    exports.stringifyDocument = stringifyDocument;
  }
});

// node_modules/yaml/dist/doc/Document.js
var require_Document = __commonJS({
  "node_modules/yaml/dist/doc/Document.js"(exports) {
    "use strict";
    var Alias = require_Alias();
    var Collection = require_Collection();
    var identity = require_identity();
    var Pair = require_Pair();
    var toJS = require_toJS();
    var Schema = require_Schema();
    var stringifyDocument = require_stringifyDocument();
    var anchors = require_anchors();
    var applyReviver = require_applyReviver();
    var createNode = require_createNode();
    var directives = require_directives();
    var Document = class _Document {
      constructor(value, replacer, options) {
        this.commentBefore = null;
        this.comment = null;
        this.errors = [];
        this.warnings = [];
        Object.defineProperty(this, identity.NODE_TYPE, { value: identity.DOC });
        let _replacer = null;
        if (typeof replacer === "function" || Array.isArray(replacer)) {
          _replacer = replacer;
        } else if (options === void 0 && replacer) {
          options = replacer;
          replacer = void 0;
        }
        const opt = Object.assign({
          intAsBigInt: false,
          keepSourceTokens: false,
          logLevel: "warn",
          prettyErrors: true,
          strict: true,
          stringKeys: false,
          uniqueKeys: true,
          version: "1.2"
        }, options);
        this.options = opt;
        let { version } = opt;
        if (options?._directives) {
          this.directives = options._directives.atDocument();
          if (this.directives.yaml.explicit)
            version = this.directives.yaml.version;
        } else
          this.directives = new directives.Directives({ version });
        this.setSchema(version, options);
        this.contents = value === void 0 ? null : this.createNode(value, _replacer, options);
      }
      /**
       * Create a deep copy of this Document and its contents.
       *
       * Custom Node values that inherit from `Object` still refer to their original instances.
       */
      clone() {
        const copy = Object.create(_Document.prototype, {
          [identity.NODE_TYPE]: { value: identity.DOC }
        });
        copy.commentBefore = this.commentBefore;
        copy.comment = this.comment;
        copy.errors = this.errors.slice();
        copy.warnings = this.warnings.slice();
        copy.options = Object.assign({}, this.options);
        if (this.directives)
          copy.directives = this.directives.clone();
        copy.schema = this.schema.clone();
        copy.contents = identity.isNode(this.contents) ? this.contents.clone(copy.schema) : this.contents;
        if (this.range)
          copy.range = this.range.slice();
        return copy;
      }
      /** Adds a value to the document. */
      add(value) {
        if (assertCollection(this.contents))
          this.contents.add(value);
      }
      /** Adds a value to the document. */
      addIn(path17, value) {
        if (assertCollection(this.contents))
          this.contents.addIn(path17, value);
      }
      /**
       * Create a new `Alias` node, ensuring that the target `node` has the required anchor.
       *
       * If `node` already has an anchor, `name` is ignored.
       * Otherwise, the `node.anchor` value will be set to `name`,
       * or if an anchor with that name is already present in the document,
       * `name` will be used as a prefix for a new unique anchor.
       * If `name` is undefined, the generated anchor will use 'a' as a prefix.
       */
      createAlias(node, name) {
        if (!node.anchor) {
          const prev = anchors.anchorNames(this);
          node.anchor = // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing
          !name || prev.has(name) ? anchors.findNewAnchor(name || "a", prev) : name;
        }
        return new Alias.Alias(node.anchor);
      }
      createNode(value, replacer, options) {
        let _replacer = void 0;
        if (typeof replacer === "function") {
          value = replacer.call({ "": value }, "", value);
          _replacer = replacer;
        } else if (Array.isArray(replacer)) {
          const keyToStr = (v) => typeof v === "number" || v instanceof String || v instanceof Number;
          const asStr2 = replacer.filter(keyToStr).map(String);
          if (asStr2.length > 0)
            replacer = replacer.concat(asStr2);
          _replacer = replacer;
        } else if (options === void 0 && replacer) {
          options = replacer;
          replacer = void 0;
        }
        const { aliasDuplicateObjects, anchorPrefix, flow, keepUndefined, onTagObj, tag } = options ?? {};
        const { onAnchor, setAnchors, sourceObjects } = anchors.createNodeAnchors(
          this,
          // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing
          anchorPrefix || "a"
        );
        const ctx = {
          aliasDuplicateObjects: aliasDuplicateObjects ?? true,
          keepUndefined: keepUndefined ?? false,
          onAnchor,
          onTagObj,
          replacer: _replacer,
          schema: this.schema,
          sourceObjects
        };
        const node = createNode.createNode(value, tag, ctx);
        if (flow && identity.isCollection(node))
          node.flow = true;
        setAnchors();
        return node;
      }
      /**
       * Convert a key and a value into a `Pair` using the current schema,
       * recursively wrapping all values as `Scalar` or `Collection` nodes.
       */
      createPair(key, value, options = {}) {
        const k = this.createNode(key, null, options);
        const v = this.createNode(value, null, options);
        return new Pair.Pair(k, v);
      }
      /**
       * Removes a value from the document.
       * @returns `true` if the item was found and removed.
       */
      delete(key) {
        return assertCollection(this.contents) ? this.contents.delete(key) : false;
      }
      /**
       * Removes a value from the document.
       * @returns `true` if the item was found and removed.
       */
      deleteIn(path17) {
        if (Collection.isEmptyPath(path17)) {
          if (this.contents == null)
            return false;
          this.contents = null;
          return true;
        }
        return assertCollection(this.contents) ? this.contents.deleteIn(path17) : false;
      }
      /**
       * Returns item at `key`, or `undefined` if not found. By default unwraps
       * scalar values from their surrounding node; to disable set `keepScalar` to
       * `true` (collections are always returned intact).
       */
      get(key, keepScalar) {
        return identity.isCollection(this.contents) ? this.contents.get(key, keepScalar) : void 0;
      }
      /**
       * Returns item at `path`, or `undefined` if not found. By default unwraps
       * scalar values from their surrounding node; to disable set `keepScalar` to
       * `true` (collections are always returned intact).
       */
      getIn(path17, keepScalar) {
        if (Collection.isEmptyPath(path17))
          return !keepScalar && identity.isScalar(this.contents) ? this.contents.value : this.contents;
        return identity.isCollection(this.contents) ? this.contents.getIn(path17, keepScalar) : void 0;
      }
      /**
       * Checks if the document includes a value with the key `key`.
       */
      has(key) {
        return identity.isCollection(this.contents) ? this.contents.has(key) : false;
      }
      /**
       * Checks if the document includes a value at `path`.
       */
      hasIn(path17) {
        if (Collection.isEmptyPath(path17))
          return this.contents !== void 0;
        return identity.isCollection(this.contents) ? this.contents.hasIn(path17) : false;
      }
      /**
       * Sets a value in this document. For `!!set`, `value` needs to be a
       * boolean to add/remove the item from the set.
       */
      set(key, value) {
        if (this.contents == null) {
          this.contents = Collection.collectionFromPath(this.schema, [key], value);
        } else if (assertCollection(this.contents)) {
          this.contents.set(key, value);
        }
      }
      /**
       * Sets a value in this document. For `!!set`, `value` needs to be a
       * boolean to add/remove the item from the set.
       */
      setIn(path17, value) {
        if (Collection.isEmptyPath(path17)) {
          this.contents = value;
        } else if (this.contents == null) {
          this.contents = Collection.collectionFromPath(this.schema, Array.from(path17), value);
        } else if (assertCollection(this.contents)) {
          this.contents.setIn(path17, value);
        }
      }
      /**
       * Change the YAML version and schema used by the document.
       * A `null` version disables support for directives, explicit tags, anchors, and aliases.
       * It also requires the `schema` option to be given as a `Schema` instance value.
       *
       * Overrides all previously set schema options.
       */
      setSchema(version, options = {}) {
        if (typeof version === "number")
          version = String(version);
        let opt;
        switch (version) {
          case "1.1":
            if (this.directives)
              this.directives.yaml.version = "1.1";
            else
              this.directives = new directives.Directives({ version: "1.1" });
            opt = { resolveKnownTags: false, schema: "yaml-1.1" };
            break;
          case "1.2":
          case "next":
            if (this.directives)
              this.directives.yaml.version = version;
            else
              this.directives = new directives.Directives({ version });
            opt = { resolveKnownTags: true, schema: "core" };
            break;
          case null:
            if (this.directives)
              delete this.directives;
            opt = null;
            break;
          default: {
            const sv = JSON.stringify(version);
            throw new Error(`Expected '1.1', '1.2' or null as first argument, but found: ${sv}`);
          }
        }
        if (options.schema instanceof Object)
          this.schema = options.schema;
        else if (opt)
          this.schema = new Schema.Schema(Object.assign(opt, options));
        else
          throw new Error(`With a null YAML version, the { schema: Schema } option is required`);
      }
      // json & jsonArg are only used from toJSON()
      toJS({ json, jsonArg, mapAsMap, maxAliasCount, onAnchor, reviver } = {}) {
        const ctx = {
          anchors: /* @__PURE__ */ new Map(),
          doc: this,
          keep: !json,
          mapAsMap: mapAsMap === true,
          mapKeyWarned: false,
          maxAliasCount: typeof maxAliasCount === "number" ? maxAliasCount : 100
        };
        const res = toJS.toJS(this.contents, jsonArg ?? "", ctx);
        if (typeof onAnchor === "function")
          for (const { count, res: res2 } of ctx.anchors.values())
            onAnchor(res2, count);
        return typeof reviver === "function" ? applyReviver.applyReviver(reviver, { "": res }, "", res) : res;
      }
      /**
       * A JSON representation of the document `contents`.
       *
       * @param jsonArg Used by `JSON.stringify` to indicate the array index or
       *   property name.
       */
      toJSON(jsonArg, onAnchor) {
        return this.toJS({ json: true, jsonArg, mapAsMap: false, onAnchor });
      }
      /** A YAML representation of the document. */
      toString(options = {}) {
        if (this.errors.length > 0)
          throw new Error("Document with errors cannot be stringified");
        if ("indent" in options && (!Number.isInteger(options.indent) || Number(options.indent) <= 0)) {
          const s = JSON.stringify(options.indent);
          throw new Error(`"indent" option must be a positive integer, not ${s}`);
        }
        return stringifyDocument.stringifyDocument(this, options);
      }
    };
    function assertCollection(contents) {
      if (identity.isCollection(contents))
        return true;
      throw new Error("Expected a YAML collection as document contents");
    }
    exports.Document = Document;
  }
});

// node_modules/yaml/dist/errors.js
var require_errors = __commonJS({
  "node_modules/yaml/dist/errors.js"(exports) {
    "use strict";
    var YAMLError = class extends Error {
      constructor(name, pos, code, message) {
        super();
        this.name = name;
        this.code = code;
        this.message = message;
        this.pos = pos;
      }
    };
    var YAMLParseError = class extends YAMLError {
      constructor(pos, code, message) {
        super("YAMLParseError", pos, code, message);
      }
    };
    var YAMLWarning = class extends YAMLError {
      constructor(pos, code, message) {
        super("YAMLWarning", pos, code, message);
      }
    };
    var prettifyError = (src, lc) => (error) => {
      if (error.pos[0] === -1)
        return;
      error.linePos = error.pos.map((pos) => lc.linePos(pos));
      const { line, col } = error.linePos[0];
      error.message += ` at line ${line}, column ${col}`;
      let ci = col - 1;
      let lineStr = src.substring(lc.lineStarts[line - 1], lc.lineStarts[line]).replace(/[\n\r]+$/, "");
      if (ci >= 60 && lineStr.length > 80) {
        const trimStart = Math.min(ci - 39, lineStr.length - 79);
        lineStr = "\u2026" + lineStr.substring(trimStart);
        ci -= trimStart - 1;
      }
      if (lineStr.length > 80)
        lineStr = lineStr.substring(0, 79) + "\u2026";
      if (line > 1 && /^ *$/.test(lineStr.substring(0, ci))) {
        let prev = src.substring(lc.lineStarts[line - 2], lc.lineStarts[line - 1]);
        if (prev.length > 80)
          prev = prev.substring(0, 79) + "\u2026\n";
        lineStr = prev + lineStr;
      }
      if (/[^ ]/.test(lineStr)) {
        let count = 1;
        const end = error.linePos[1];
        if (end?.line === line && end.col > col) {
          count = Math.max(1, Math.min(end.col - col, 80 - ci));
        }
        const pointer = " ".repeat(ci) + "^".repeat(count);
        error.message += `:

${lineStr}
${pointer}
`;
      }
    };
    exports.YAMLError = YAMLError;
    exports.YAMLParseError = YAMLParseError;
    exports.YAMLWarning = YAMLWarning;
    exports.prettifyError = prettifyError;
  }
});

// node_modules/yaml/dist/compose/resolve-props.js
var require_resolve_props = __commonJS({
  "node_modules/yaml/dist/compose/resolve-props.js"(exports) {
    "use strict";
    function resolveProps(tokens, { flow, indicator, next, offset, onError, parentIndent, startOnNewline }) {
      let spaceBefore = false;
      let atNewline = startOnNewline;
      let hasSpace = startOnNewline;
      let comment = "";
      let commentSep = "";
      let hasNewline = false;
      let reqSpace = false;
      let tab = null;
      let anchor = null;
      let tag = null;
      let newlineAfterProp = null;
      let comma = null;
      let found = null;
      let start = null;
      for (const token of tokens) {
        if (reqSpace) {
          if (token.type !== "space" && token.type !== "newline" && token.type !== "comma")
            onError(token.offset, "MISSING_CHAR", "Tags and anchors must be separated from the next token by white space");
          reqSpace = false;
        }
        if (tab) {
          if (atNewline && token.type !== "comment" && token.type !== "newline") {
            onError(tab, "TAB_AS_INDENT", "Tabs are not allowed as indentation");
          }
          tab = null;
        }
        switch (token.type) {
          case "space":
            if (!flow && (indicator !== "doc-start" || next?.type !== "flow-collection") && token.source.includes("	")) {
              tab = token;
            }
            hasSpace = true;
            break;
          case "comment": {
            if (!hasSpace)
              onError(token, "MISSING_CHAR", "Comments must be separated from other tokens by white space characters");
            const cb = token.source.substring(1) || " ";
            if (!comment)
              comment = cb;
            else
              comment += commentSep + cb;
            commentSep = "";
            atNewline = false;
            break;
          }
          case "newline":
            if (atNewline) {
              if (comment)
                comment += token.source;
              else if (!found || indicator !== "seq-item-ind")
                spaceBefore = true;
            } else
              commentSep += token.source;
            atNewline = true;
            hasNewline = true;
            if (anchor || tag)
              newlineAfterProp = token;
            hasSpace = true;
            break;
          case "anchor":
            if (anchor)
              onError(token, "MULTIPLE_ANCHORS", "A node can have at most one anchor");
            if (token.source.endsWith(":"))
              onError(token.offset + token.source.length - 1, "BAD_ALIAS", "Anchor ending in : is ambiguous", true);
            anchor = token;
            start ?? (start = token.offset);
            atNewline = false;
            hasSpace = false;
            reqSpace = true;
            break;
          case "tag": {
            if (tag)
              onError(token, "MULTIPLE_TAGS", "A node can have at most one tag");
            tag = token;
            start ?? (start = token.offset);
            atNewline = false;
            hasSpace = false;
            reqSpace = true;
            break;
          }
          case indicator:
            if (anchor || tag)
              onError(token, "BAD_PROP_ORDER", `Anchors and tags must be after the ${token.source} indicator`);
            if (found)
              onError(token, "UNEXPECTED_TOKEN", `Unexpected ${token.source} in ${flow ?? "collection"}`);
            found = token;
            atNewline = indicator === "seq-item-ind" || indicator === "explicit-key-ind";
            hasSpace = false;
            break;
          case "comma":
            if (flow) {
              if (comma)
                onError(token, "UNEXPECTED_TOKEN", `Unexpected , in ${flow}`);
              comma = token;
              atNewline = false;
              hasSpace = false;
              break;
            }
          // else fallthrough
          default:
            onError(token, "UNEXPECTED_TOKEN", `Unexpected ${token.type} token`);
            atNewline = false;
            hasSpace = false;
        }
      }
      const last = tokens[tokens.length - 1];
      const end = last ? last.offset + last.source.length : offset;
      if (reqSpace && next && next.type !== "space" && next.type !== "newline" && next.type !== "comma" && (next.type !== "scalar" || next.source !== "")) {
        onError(next.offset, "MISSING_CHAR", "Tags and anchors must be separated from the next token by white space");
      }
      if (tab && (atNewline && tab.indent <= parentIndent || next?.type === "block-map" || next?.type === "block-seq"))
        onError(tab, "TAB_AS_INDENT", "Tabs are not allowed as indentation");
      return {
        comma,
        found,
        spaceBefore,
        comment,
        hasNewline,
        anchor,
        tag,
        newlineAfterProp,
        end,
        start: start ?? end
      };
    }
    exports.resolveProps = resolveProps;
  }
});

// node_modules/yaml/dist/compose/util-contains-newline.js
var require_util_contains_newline = __commonJS({
  "node_modules/yaml/dist/compose/util-contains-newline.js"(exports) {
    "use strict";
    function containsNewline(key) {
      if (!key)
        return null;
      switch (key.type) {
        case "alias":
        case "scalar":
        case "double-quoted-scalar":
        case "single-quoted-scalar":
          if (key.source.includes("\n"))
            return true;
          if (key.end) {
            for (const st of key.end)
              if (st.type === "newline")
                return true;
          }
          return false;
        case "flow-collection":
          for (const it of key.items) {
            for (const st of it.start)
              if (st.type === "newline")
                return true;
            if (it.sep) {
              for (const st of it.sep)
                if (st.type === "newline")
                  return true;
            }
            if (containsNewline(it.key) || containsNewline(it.value))
              return true;
          }
          return false;
        default:
          return true;
      }
    }
    exports.containsNewline = containsNewline;
  }
});

// node_modules/yaml/dist/compose/util-flow-indent-check.js
var require_util_flow_indent_check = __commonJS({
  "node_modules/yaml/dist/compose/util-flow-indent-check.js"(exports) {
    "use strict";
    var utilContainsNewline = require_util_contains_newline();
    function flowIndentCheck(indent, fc, onError) {
      if (fc?.type === "flow-collection") {
        const end = fc.end[0];
        if (end.indent === indent && (end.source === "]" || end.source === "}") && utilContainsNewline.containsNewline(fc)) {
          const msg = "Flow end indicator should be more indented than parent";
          onError(end, "BAD_INDENT", msg, true);
        }
      }
    }
    exports.flowIndentCheck = flowIndentCheck;
  }
});

// node_modules/yaml/dist/compose/util-map-includes.js
var require_util_map_includes = __commonJS({
  "node_modules/yaml/dist/compose/util-map-includes.js"(exports) {
    "use strict";
    var identity = require_identity();
    function mapIncludes(ctx, items, search) {
      const { uniqueKeys } = ctx.options;
      if (uniqueKeys === false)
        return false;
      const isEqual = typeof uniqueKeys === "function" ? uniqueKeys : (a, b) => a === b || identity.isScalar(a) && identity.isScalar(b) && a.value === b.value;
      return items.some((pair) => isEqual(pair.key, search));
    }
    exports.mapIncludes = mapIncludes;
  }
});

// node_modules/yaml/dist/compose/resolve-block-map.js
var require_resolve_block_map = __commonJS({
  "node_modules/yaml/dist/compose/resolve-block-map.js"(exports) {
    "use strict";
    var Pair = require_Pair();
    var YAMLMap = require_YAMLMap();
    var resolveProps = require_resolve_props();
    var utilContainsNewline = require_util_contains_newline();
    var utilFlowIndentCheck = require_util_flow_indent_check();
    var utilMapIncludes = require_util_map_includes();
    var startColMsg = "All mapping items must start at the same column";
    function resolveBlockMap({ composeNode, composeEmptyNode }, ctx, bm, onError, tag) {
      const NodeClass = tag?.nodeClass ?? YAMLMap.YAMLMap;
      const map = new NodeClass(ctx.schema);
      if (ctx.atRoot)
        ctx.atRoot = false;
      let offset = bm.offset;
      let commentEnd = null;
      for (const collItem of bm.items) {
        const { start, key, sep, value } = collItem;
        const keyProps = resolveProps.resolveProps(start, {
          indicator: "explicit-key-ind",
          next: key ?? sep?.[0],
          offset,
          onError,
          parentIndent: bm.indent,
          startOnNewline: true
        });
        const implicitKey = !keyProps.found;
        if (implicitKey) {
          if (key) {
            if (key.type === "block-seq")
              onError(offset, "BLOCK_AS_IMPLICIT_KEY", "A block sequence may not be used as an implicit map key");
            else if ("indent" in key && key.indent !== bm.indent)
              onError(offset, "BAD_INDENT", startColMsg);
          }
          if (!keyProps.anchor && !keyProps.tag && !sep) {
            commentEnd = keyProps.end;
            if (keyProps.comment) {
              if (map.comment)
                map.comment += "\n" + keyProps.comment;
              else
                map.comment = keyProps.comment;
            }
            continue;
          }
          if (keyProps.newlineAfterProp || utilContainsNewline.containsNewline(key)) {
            onError(key ?? start[start.length - 1], "MULTILINE_IMPLICIT_KEY", "Implicit keys need to be on a single line");
          }
        } else if (keyProps.found?.indent !== bm.indent) {
          onError(offset, "BAD_INDENT", startColMsg);
        }
        ctx.atKey = true;
        const keyStart = keyProps.end;
        const keyNode = key ? composeNode(ctx, key, keyProps, onError) : composeEmptyNode(ctx, keyStart, start, null, keyProps, onError);
        if (ctx.schema.compat)
          utilFlowIndentCheck.flowIndentCheck(bm.indent, key, onError);
        ctx.atKey = false;
        if (utilMapIncludes.mapIncludes(ctx, map.items, keyNode))
          onError(keyStart, "DUPLICATE_KEY", "Map keys must be unique");
        const valueProps = resolveProps.resolveProps(sep ?? [], {
          indicator: "map-value-ind",
          next: value,
          offset: keyNode.range[2],
          onError,
          parentIndent: bm.indent,
          startOnNewline: !key || key.type === "block-scalar"
        });
        offset = valueProps.end;
        if (valueProps.found) {
          if (implicitKey) {
            if (value?.type === "block-map" && !valueProps.hasNewline)
              onError(offset, "BLOCK_AS_IMPLICIT_KEY", "Nested mappings are not allowed in compact mappings");
            if (ctx.options.strict && keyProps.start < valueProps.found.offset - 1024)
              onError(keyNode.range, "KEY_OVER_1024_CHARS", "The : indicator must be at most 1024 chars after the start of an implicit block mapping key");
          }
          const valueNode = value ? composeNode(ctx, value, valueProps, onError) : composeEmptyNode(ctx, offset, sep, null, valueProps, onError);
          if (ctx.schema.compat)
            utilFlowIndentCheck.flowIndentCheck(bm.indent, value, onError);
          offset = valueNode.range[2];
          const pair = new Pair.Pair(keyNode, valueNode);
          if (ctx.options.keepSourceTokens)
            pair.srcToken = collItem;
          map.items.push(pair);
        } else {
          if (implicitKey)
            onError(keyNode.range, "MISSING_CHAR", "Implicit map keys need to be followed by map values");
          if (valueProps.comment) {
            if (keyNode.comment)
              keyNode.comment += "\n" + valueProps.comment;
            else
              keyNode.comment = valueProps.comment;
          }
          const pair = new Pair.Pair(keyNode);
          if (ctx.options.keepSourceTokens)
            pair.srcToken = collItem;
          map.items.push(pair);
        }
      }
      if (commentEnd && commentEnd < offset)
        onError(commentEnd, "IMPOSSIBLE", "Map comment with trailing content");
      map.range = [bm.offset, offset, commentEnd ?? offset];
      return map;
    }
    exports.resolveBlockMap = resolveBlockMap;
  }
});

// node_modules/yaml/dist/compose/resolve-block-seq.js
var require_resolve_block_seq = __commonJS({
  "node_modules/yaml/dist/compose/resolve-block-seq.js"(exports) {
    "use strict";
    var YAMLSeq = require_YAMLSeq();
    var resolveProps = require_resolve_props();
    var utilFlowIndentCheck = require_util_flow_indent_check();
    function resolveBlockSeq({ composeNode, composeEmptyNode }, ctx, bs, onError, tag) {
      const NodeClass = tag?.nodeClass ?? YAMLSeq.YAMLSeq;
      const seq = new NodeClass(ctx.schema);
      if (ctx.atRoot)
        ctx.atRoot = false;
      if (ctx.atKey)
        ctx.atKey = false;
      let offset = bs.offset;
      let commentEnd = null;
      for (const { start, value } of bs.items) {
        const props = resolveProps.resolveProps(start, {
          indicator: "seq-item-ind",
          next: value,
          offset,
          onError,
          parentIndent: bs.indent,
          startOnNewline: true
        });
        if (!props.found) {
          if (props.anchor || props.tag || value) {
            if (value?.type === "block-seq")
              onError(props.end, "BAD_INDENT", "All sequence items must start at the same column");
            else
              onError(offset, "MISSING_CHAR", "Sequence item without - indicator");
          } else {
            commentEnd = props.end;
            if (props.comment)
              seq.comment = props.comment;
            continue;
          }
        }
        const node = value ? composeNode(ctx, value, props, onError) : composeEmptyNode(ctx, props.end, start, null, props, onError);
        if (ctx.schema.compat)
          utilFlowIndentCheck.flowIndentCheck(bs.indent, value, onError);
        offset = node.range[2];
        seq.items.push(node);
      }
      seq.range = [bs.offset, offset, commentEnd ?? offset];
      return seq;
    }
    exports.resolveBlockSeq = resolveBlockSeq;
  }
});

// node_modules/yaml/dist/compose/resolve-end.js
var require_resolve_end = __commonJS({
  "node_modules/yaml/dist/compose/resolve-end.js"(exports) {
    "use strict";
    function resolveEnd(end, offset, reqSpace, onError) {
      let comment = "";
      if (end) {
        let hasSpace = false;
        let sep = "";
        for (const token of end) {
          const { source, type } = token;
          switch (type) {
            case "space":
              hasSpace = true;
              break;
            case "comment": {
              if (reqSpace && !hasSpace)
                onError(token, "MISSING_CHAR", "Comments must be separated from other tokens by white space characters");
              const cb = source.substring(1) || " ";
              if (!comment)
                comment = cb;
              else
                comment += sep + cb;
              sep = "";
              break;
            }
            case "newline":
              if (comment)
                sep += source;
              hasSpace = true;
              break;
            default:
              onError(token, "UNEXPECTED_TOKEN", `Unexpected ${type} at node end`);
          }
          offset += source.length;
        }
      }
      return { comment, offset };
    }
    exports.resolveEnd = resolveEnd;
  }
});

// node_modules/yaml/dist/compose/resolve-flow-collection.js
var require_resolve_flow_collection = __commonJS({
  "node_modules/yaml/dist/compose/resolve-flow-collection.js"(exports) {
    "use strict";
    var identity = require_identity();
    var Pair = require_Pair();
    var YAMLMap = require_YAMLMap();
    var YAMLSeq = require_YAMLSeq();
    var resolveEnd = require_resolve_end();
    var resolveProps = require_resolve_props();
    var utilContainsNewline = require_util_contains_newline();
    var utilMapIncludes = require_util_map_includes();
    var blockMsg = "Block collections are not allowed within flow collections";
    var isBlock = (token) => token && (token.type === "block-map" || token.type === "block-seq");
    function resolveFlowCollection({ composeNode, composeEmptyNode }, ctx, fc, onError, tag) {
      const isMap = fc.start.source === "{";
      const fcName = isMap ? "flow map" : "flow sequence";
      const NodeClass = tag?.nodeClass ?? (isMap ? YAMLMap.YAMLMap : YAMLSeq.YAMLSeq);
      const coll = new NodeClass(ctx.schema);
      coll.flow = true;
      const atRoot = ctx.atRoot;
      if (atRoot)
        ctx.atRoot = false;
      if (ctx.atKey)
        ctx.atKey = false;
      let offset = fc.offset + fc.start.source.length;
      for (let i = 0; i < fc.items.length; ++i) {
        const collItem = fc.items[i];
        const { start, key, sep, value } = collItem;
        const props = resolveProps.resolveProps(start, {
          flow: fcName,
          indicator: "explicit-key-ind",
          next: key ?? sep?.[0],
          offset,
          onError,
          parentIndent: fc.indent,
          startOnNewline: false
        });
        if (!props.found) {
          if (!props.anchor && !props.tag && !sep && !value) {
            if (i === 0 && props.comma)
              onError(props.comma, "UNEXPECTED_TOKEN", `Unexpected , in ${fcName}`);
            else if (i < fc.items.length - 1)
              onError(props.start, "UNEXPECTED_TOKEN", `Unexpected empty item in ${fcName}`);
            if (props.comment) {
              if (coll.comment)
                coll.comment += "\n" + props.comment;
              else
                coll.comment = props.comment;
            }
            offset = props.end;
            continue;
          }
          if (!isMap && ctx.options.strict && utilContainsNewline.containsNewline(key))
            onError(
              key,
              // checked by containsNewline()
              "MULTILINE_IMPLICIT_KEY",
              "Implicit keys of flow sequence pairs need to be on a single line"
            );
        }
        if (i === 0) {
          if (props.comma)
            onError(props.comma, "UNEXPECTED_TOKEN", `Unexpected , in ${fcName}`);
        } else {
          if (!props.comma)
            onError(props.start, "MISSING_CHAR", `Missing , between ${fcName} items`);
          if (props.comment) {
            let prevItemComment = "";
            loop: for (const st of start) {
              switch (st.type) {
                case "comma":
                case "space":
                  break;
                case "comment":
                  prevItemComment = st.source.substring(1);
                  break loop;
                default:
                  break loop;
              }
            }
            if (prevItemComment) {
              let prev = coll.items[coll.items.length - 1];
              if (identity.isPair(prev))
                prev = prev.value ?? prev.key;
              if (prev.comment)
                prev.comment += "\n" + prevItemComment;
              else
                prev.comment = prevItemComment;
              props.comment = props.comment.substring(prevItemComment.length + 1);
            }
          }
        }
        if (!isMap && !sep && !props.found) {
          const valueNode = value ? composeNode(ctx, value, props, onError) : composeEmptyNode(ctx, props.end, sep, null, props, onError);
          coll.items.push(valueNode);
          offset = valueNode.range[2];
          if (isBlock(value))
            onError(valueNode.range, "BLOCK_IN_FLOW", blockMsg);
        } else {
          ctx.atKey = true;
          const keyStart = props.end;
          const keyNode = key ? composeNode(ctx, key, props, onError) : composeEmptyNode(ctx, keyStart, start, null, props, onError);
          if (isBlock(key))
            onError(keyNode.range, "BLOCK_IN_FLOW", blockMsg);
          ctx.atKey = false;
          const valueProps = resolveProps.resolveProps(sep ?? [], {
            flow: fcName,
            indicator: "map-value-ind",
            next: value,
            offset: keyNode.range[2],
            onError,
            parentIndent: fc.indent,
            startOnNewline: false
          });
          if (valueProps.found) {
            if (!isMap && !props.found && ctx.options.strict) {
              if (sep)
                for (const st of sep) {
                  if (st === valueProps.found)
                    break;
                  if (st.type === "newline") {
                    onError(st, "MULTILINE_IMPLICIT_KEY", "Implicit keys of flow sequence pairs need to be on a single line");
                    break;
                  }
                }
              if (props.start < valueProps.found.offset - 1024)
                onError(valueProps.found, "KEY_OVER_1024_CHARS", "The : indicator must be at most 1024 chars after the start of an implicit flow sequence key");
            }
          } else if (value) {
            if ("source" in value && value.source?.[0] === ":")
              onError(value, "MISSING_CHAR", `Missing space after : in ${fcName}`);
            else
              onError(valueProps.start, "MISSING_CHAR", `Missing , or : between ${fcName} items`);
          }
          const valueNode = value ? composeNode(ctx, value, valueProps, onError) : valueProps.found ? composeEmptyNode(ctx, valueProps.end, sep, null, valueProps, onError) : null;
          if (valueNode) {
            if (isBlock(value))
              onError(valueNode.range, "BLOCK_IN_FLOW", blockMsg);
          } else if (valueProps.comment) {
            if (keyNode.comment)
              keyNode.comment += "\n" + valueProps.comment;
            else
              keyNode.comment = valueProps.comment;
          }
          const pair = new Pair.Pair(keyNode, valueNode);
          if (ctx.options.keepSourceTokens)
            pair.srcToken = collItem;
          if (isMap) {
            const map = coll;
            if (utilMapIncludes.mapIncludes(ctx, map.items, keyNode))
              onError(keyStart, "DUPLICATE_KEY", "Map keys must be unique");
            map.items.push(pair);
          } else {
            const map = new YAMLMap.YAMLMap(ctx.schema);
            map.flow = true;
            map.items.push(pair);
            const endRange = (valueNode ?? keyNode).range;
            map.range = [keyNode.range[0], endRange[1], endRange[2]];
            coll.items.push(map);
          }
          offset = valueNode ? valueNode.range[2] : valueProps.end;
        }
      }
      const expectedEnd = isMap ? "}" : "]";
      const [ce, ...ee] = fc.end;
      let cePos = offset;
      if (ce?.source === expectedEnd)
        cePos = ce.offset + ce.source.length;
      else {
        const name = fcName[0].toUpperCase() + fcName.substring(1);
        const msg = atRoot ? `${name} must end with a ${expectedEnd}` : `${name} in block collection must be sufficiently indented and end with a ${expectedEnd}`;
        onError(offset, atRoot ? "MISSING_CHAR" : "BAD_INDENT", msg);
        if (ce && ce.source.length !== 1)
          ee.unshift(ce);
      }
      if (ee.length > 0) {
        const end = resolveEnd.resolveEnd(ee, cePos, ctx.options.strict, onError);
        if (end.comment) {
          if (coll.comment)
            coll.comment += "\n" + end.comment;
          else
            coll.comment = end.comment;
        }
        coll.range = [fc.offset, cePos, end.offset];
      } else {
        coll.range = [fc.offset, cePos, cePos];
      }
      return coll;
    }
    exports.resolveFlowCollection = resolveFlowCollection;
  }
});

// node_modules/yaml/dist/compose/compose-collection.js
var require_compose_collection = __commonJS({
  "node_modules/yaml/dist/compose/compose-collection.js"(exports) {
    "use strict";
    var identity = require_identity();
    var Scalar = require_Scalar();
    var YAMLMap = require_YAMLMap();
    var YAMLSeq = require_YAMLSeq();
    var resolveBlockMap = require_resolve_block_map();
    var resolveBlockSeq = require_resolve_block_seq();
    var resolveFlowCollection = require_resolve_flow_collection();
    function resolveCollection(CN, ctx, token, onError, tagName, tag) {
      const coll = token.type === "block-map" ? resolveBlockMap.resolveBlockMap(CN, ctx, token, onError, tag) : token.type === "block-seq" ? resolveBlockSeq.resolveBlockSeq(CN, ctx, token, onError, tag) : resolveFlowCollection.resolveFlowCollection(CN, ctx, token, onError, tag);
      const Coll = coll.constructor;
      if (tagName === "!" || tagName === Coll.tagName) {
        coll.tag = Coll.tagName;
        return coll;
      }
      if (tagName)
        coll.tag = tagName;
      return coll;
    }
    function composeCollection(CN, ctx, token, props, onError) {
      const tagToken = props.tag;
      const tagName = !tagToken ? null : ctx.directives.tagName(tagToken.source, (msg) => onError(tagToken, "TAG_RESOLVE_FAILED", msg));
      if (token.type === "block-seq") {
        const { anchor, newlineAfterProp: nl } = props;
        const lastProp = anchor && tagToken ? anchor.offset > tagToken.offset ? anchor : tagToken : anchor ?? tagToken;
        if (lastProp && (!nl || nl.offset < lastProp.offset)) {
          const message = "Missing newline after block sequence props";
          onError(lastProp, "MISSING_CHAR", message);
        }
      }
      const expType = token.type === "block-map" ? "map" : token.type === "block-seq" ? "seq" : token.start.source === "{" ? "map" : "seq";
      if (!tagToken || !tagName || tagName === "!" || tagName === YAMLMap.YAMLMap.tagName && expType === "map" || tagName === YAMLSeq.YAMLSeq.tagName && expType === "seq") {
        return resolveCollection(CN, ctx, token, onError, tagName);
      }
      let tag = ctx.schema.tags.find((t) => t.tag === tagName && t.collection === expType);
      if (!tag) {
        const kt = ctx.schema.knownTags[tagName];
        if (kt?.collection === expType) {
          ctx.schema.tags.push(Object.assign({}, kt, { default: false }));
          tag = kt;
        } else {
          if (kt) {
            onError(tagToken, "BAD_COLLECTION_TYPE", `${kt.tag} used for ${expType} collection, but expects ${kt.collection ?? "scalar"}`, true);
          } else {
            onError(tagToken, "TAG_RESOLVE_FAILED", `Unresolved tag: ${tagName}`, true);
          }
          return resolveCollection(CN, ctx, token, onError, tagName);
        }
      }
      const coll = resolveCollection(CN, ctx, token, onError, tagName, tag);
      const res = tag.resolve?.(coll, (msg) => onError(tagToken, "TAG_RESOLVE_FAILED", msg), ctx.options) ?? coll;
      const node = identity.isNode(res) ? res : new Scalar.Scalar(res);
      node.range = coll.range;
      node.tag = tagName;
      if (tag?.format)
        node.format = tag.format;
      return node;
    }
    exports.composeCollection = composeCollection;
  }
});

// node_modules/yaml/dist/compose/resolve-block-scalar.js
var require_resolve_block_scalar = __commonJS({
  "node_modules/yaml/dist/compose/resolve-block-scalar.js"(exports) {
    "use strict";
    var Scalar = require_Scalar();
    function resolveBlockScalar(ctx, scalar, onError) {
      const start = scalar.offset;
      const header = parseBlockScalarHeader(scalar, ctx.options.strict, onError);
      if (!header)
        return { value: "", type: null, comment: "", range: [start, start, start] };
      const type = header.mode === ">" ? Scalar.Scalar.BLOCK_FOLDED : Scalar.Scalar.BLOCK_LITERAL;
      const lines = scalar.source ? splitLines(scalar.source) : [];
      let chompStart = lines.length;
      for (let i = lines.length - 1; i >= 0; --i) {
        const content = lines[i][1];
        if (content === "" || content === "\r")
          chompStart = i;
        else
          break;
      }
      if (chompStart === 0) {
        const value2 = header.chomp === "+" && lines.length > 0 ? "\n".repeat(Math.max(1, lines.length - 1)) : "";
        let end2 = start + header.length;
        if (scalar.source)
          end2 += scalar.source.length;
        return { value: value2, type, comment: header.comment, range: [start, end2, end2] };
      }
      let trimIndent = scalar.indent + header.indent;
      let offset = scalar.offset + header.length;
      let contentStart = 0;
      for (let i = 0; i < chompStart; ++i) {
        const [indent, content] = lines[i];
        if (content === "" || content === "\r") {
          if (header.indent === 0 && indent.length > trimIndent)
            trimIndent = indent.length;
        } else {
          if (indent.length < trimIndent) {
            const message = "Block scalars with more-indented leading empty lines must use an explicit indentation indicator";
            onError(offset + indent.length, "MISSING_CHAR", message);
          }
          if (header.indent === 0)
            trimIndent = indent.length;
          contentStart = i;
          if (trimIndent === 0 && !ctx.atRoot) {
            const message = "Block scalar values in collections must be indented";
            onError(offset, "BAD_INDENT", message);
          }
          break;
        }
        offset += indent.length + content.length + 1;
      }
      for (let i = lines.length - 1; i >= chompStart; --i) {
        if (lines[i][0].length > trimIndent)
          chompStart = i + 1;
      }
      let value = "";
      let sep = "";
      let prevMoreIndented = false;
      for (let i = 0; i < contentStart; ++i)
        value += lines[i][0].slice(trimIndent) + "\n";
      for (let i = contentStart; i < chompStart; ++i) {
        let [indent, content] = lines[i];
        offset += indent.length + content.length + 1;
        const crlf = content[content.length - 1] === "\r";
        if (crlf)
          content = content.slice(0, -1);
        if (content && indent.length < trimIndent) {
          const src = header.indent ? "explicit indentation indicator" : "first line";
          const message = `Block scalar lines must not be less indented than their ${src}`;
          onError(offset - content.length - (crlf ? 2 : 1), "BAD_INDENT", message);
          indent = "";
        }
        if (type === Scalar.Scalar.BLOCK_LITERAL) {
          value += sep + indent.slice(trimIndent) + content;
          sep = "\n";
        } else if (indent.length > trimIndent || content[0] === "	") {
          if (sep === " ")
            sep = "\n";
          else if (!prevMoreIndented && sep === "\n")
            sep = "\n\n";
          value += sep + indent.slice(trimIndent) + content;
          sep = "\n";
          prevMoreIndented = true;
        } else if (content === "") {
          if (sep === "\n")
            value += "\n";
          else
            sep = "\n";
        } else {
          value += sep + content;
          sep = " ";
          prevMoreIndented = false;
        }
      }
      switch (header.chomp) {
        case "-":
          break;
        case "+":
          for (let i = chompStart; i < lines.length; ++i)
            value += "\n" + lines[i][0].slice(trimIndent);
          if (value[value.length - 1] !== "\n")
            value += "\n";
          break;
        default:
          value += "\n";
      }
      const end = start + header.length + scalar.source.length;
      return { value, type, comment: header.comment, range: [start, end, end] };
    }
    function parseBlockScalarHeader({ offset, props }, strict, onError) {
      if (props[0].type !== "block-scalar-header") {
        onError(props[0], "IMPOSSIBLE", "Block scalar header not found");
        return null;
      }
      const { source } = props[0];
      const mode = source[0];
      let indent = 0;
      let chomp = "";
      let error = -1;
      for (let i = 1; i < source.length; ++i) {
        const ch = source[i];
        if (!chomp && (ch === "-" || ch === "+"))
          chomp = ch;
        else {
          const n = Number(ch);
          if (!indent && n)
            indent = n;
          else if (error === -1)
            error = offset + i;
        }
      }
      if (error !== -1)
        onError(error, "UNEXPECTED_TOKEN", `Block scalar header includes extra characters: ${source}`);
      let hasSpace = false;
      let comment = "";
      let length = source.length;
      for (let i = 1; i < props.length; ++i) {
        const token = props[i];
        switch (token.type) {
          case "space":
            hasSpace = true;
          // fallthrough
          case "newline":
            length += token.source.length;
            break;
          case "comment":
            if (strict && !hasSpace) {
              const message = "Comments must be separated from other tokens by white space characters";
              onError(token, "MISSING_CHAR", message);
            }
            length += token.source.length;
            comment = token.source.substring(1);
            break;
          case "error":
            onError(token, "UNEXPECTED_TOKEN", token.message);
            length += token.source.length;
            break;
          /* istanbul ignore next should not happen */
          default: {
            const message = `Unexpected token in block scalar header: ${token.type}`;
            onError(token, "UNEXPECTED_TOKEN", message);
            const ts = token.source;
            if (ts && typeof ts === "string")
              length += ts.length;
          }
        }
      }
      return { mode, indent, chomp, comment, length };
    }
    function splitLines(source) {
      const split = source.split(/\n( *)/);
      const first = split[0];
      const m = first.match(/^( *)/);
      const line0 = m?.[1] ? [m[1], first.slice(m[1].length)] : ["", first];
      const lines = [line0];
      for (let i = 1; i < split.length; i += 2)
        lines.push([split[i], split[i + 1]]);
      return lines;
    }
    exports.resolveBlockScalar = resolveBlockScalar;
  }
});

// node_modules/yaml/dist/compose/resolve-flow-scalar.js
var require_resolve_flow_scalar = __commonJS({
  "node_modules/yaml/dist/compose/resolve-flow-scalar.js"(exports) {
    "use strict";
    var Scalar = require_Scalar();
    var resolveEnd = require_resolve_end();
    function resolveFlowScalar(scalar, strict, onError) {
      const { offset, type, source, end } = scalar;
      let _type;
      let value;
      const _onError = (rel, code, msg) => onError(offset + rel, code, msg);
      switch (type) {
        case "scalar":
          _type = Scalar.Scalar.PLAIN;
          value = plainValue(source, _onError);
          break;
        case "single-quoted-scalar":
          _type = Scalar.Scalar.QUOTE_SINGLE;
          value = singleQuotedValue(source, _onError);
          break;
        case "double-quoted-scalar":
          _type = Scalar.Scalar.QUOTE_DOUBLE;
          value = doubleQuotedValue(source, _onError);
          break;
        /* istanbul ignore next should not happen */
        default:
          onError(scalar, "UNEXPECTED_TOKEN", `Expected a flow scalar value, but found: ${type}`);
          return {
            value: "",
            type: null,
            comment: "",
            range: [offset, offset + source.length, offset + source.length]
          };
      }
      const valueEnd = offset + source.length;
      const re = resolveEnd.resolveEnd(end, valueEnd, strict, onError);
      return {
        value,
        type: _type,
        comment: re.comment,
        range: [offset, valueEnd, re.offset]
      };
    }
    function plainValue(source, onError) {
      let badChar = "";
      switch (source[0]) {
        /* istanbul ignore next should not happen */
        case "	":
          badChar = "a tab character";
          break;
        case ",":
          badChar = "flow indicator character ,";
          break;
        case "%":
          badChar = "directive indicator character %";
          break;
        case "|":
        case ">": {
          badChar = `block scalar indicator ${source[0]}`;
          break;
        }
        case "@":
        case "`": {
          badChar = `reserved character ${source[0]}`;
          break;
        }
      }
      if (badChar)
        onError(0, "BAD_SCALAR_START", `Plain value cannot start with ${badChar}`);
      return foldLines(source);
    }
    function singleQuotedValue(source, onError) {
      if (source[source.length - 1] !== "'" || source.length === 1)
        onError(source.length, "MISSING_CHAR", "Missing closing 'quote");
      return foldLines(source.slice(1, -1)).replace(/''/g, "'");
    }
    function foldLines(source) {
      let first, line;
      try {
        first = new RegExp("(.*?)(?<![ 	])[ 	]*\r?\n", "sy");
        line = new RegExp("[ 	]*(.*?)(?:(?<![ 	])[ 	]*)?\r?\n", "sy");
      } catch {
        first = /(.*?)[ \t]*\r?\n/sy;
        line = /[ \t]*(.*?)[ \t]*\r?\n/sy;
      }
      let match = first.exec(source);
      if (!match)
        return source;
      let res = match[1];
      let sep = " ";
      let pos = first.lastIndex;
      line.lastIndex = pos;
      while (match = line.exec(source)) {
        if (match[1] === "") {
          if (sep === "\n")
            res += sep;
          else
            sep = "\n";
        } else {
          res += sep + match[1];
          sep = " ";
        }
        pos = line.lastIndex;
      }
      const last = /[ \t]*(.*)/sy;
      last.lastIndex = pos;
      match = last.exec(source);
      return res + sep + (match?.[1] ?? "");
    }
    function doubleQuotedValue(source, onError) {
      let res = "";
      for (let i = 1; i < source.length - 1; ++i) {
        const ch = source[i];
        if (ch === "\r" && source[i + 1] === "\n")
          continue;
        if (ch === "\n") {
          const { fold, offset } = foldNewline(source, i);
          res += fold;
          i = offset;
        } else if (ch === "\\") {
          let next = source[++i];
          const cc = escapeCodes[next];
          if (cc)
            res += cc;
          else if (next === "\n") {
            next = source[i + 1];
            while (next === " " || next === "	")
              next = source[++i + 1];
          } else if (next === "\r" && source[i + 1] === "\n") {
            next = source[++i + 1];
            while (next === " " || next === "	")
              next = source[++i + 1];
          } else if (next === "x" || next === "u" || next === "U") {
            const length = next === "x" ? 2 : next === "u" ? 4 : 8;
            res += parseCharCode(source, i + 1, length, onError);
            i += length;
          } else {
            const raw = source.substr(i - 1, 2);
            onError(i - 1, "BAD_DQ_ESCAPE", `Invalid escape sequence ${raw}`);
            res += raw;
          }
        } else if (ch === " " || ch === "	") {
          const wsStart = i;
          let next = source[i + 1];
          while (next === " " || next === "	")
            next = source[++i + 1];
          if (next !== "\n" && !(next === "\r" && source[i + 2] === "\n"))
            res += i > wsStart ? source.slice(wsStart, i + 1) : ch;
        } else {
          res += ch;
        }
      }
      if (source[source.length - 1] !== '"' || source.length === 1)
        onError(source.length, "MISSING_CHAR", 'Missing closing "quote');
      return res;
    }
    function foldNewline(source, offset) {
      let fold = "";
      let ch = source[offset + 1];
      while (ch === " " || ch === "	" || ch === "\n" || ch === "\r") {
        if (ch === "\r" && source[offset + 2] !== "\n")
          break;
        if (ch === "\n")
          fold += "\n";
        offset += 1;
        ch = source[offset + 1];
      }
      if (!fold)
        fold = " ";
      return { fold, offset };
    }
    var escapeCodes = {
      "0": "\0",
      // null character
      a: "\x07",
      // bell character
      b: "\b",
      // backspace
      e: "\x1B",
      // escape character
      f: "\f",
      // form feed
      n: "\n",
      // line feed
      r: "\r",
      // carriage return
      t: "	",
      // horizontal tab
      v: "\v",
      // vertical tab
      N: "\x85",
      // Unicode next line
      _: "\xA0",
      // Unicode non-breaking space
      L: "\u2028",
      // Unicode line separator
      P: "\u2029",
      // Unicode paragraph separator
      " ": " ",
      '"': '"',
      "/": "/",
      "\\": "\\",
      "	": "	"
    };
    function parseCharCode(source, offset, length, onError) {
      const cc = source.substr(offset, length);
      const ok = cc.length === length && /^[0-9a-fA-F]+$/.test(cc);
      const code = ok ? parseInt(cc, 16) : NaN;
      try {
        return String.fromCodePoint(code);
      } catch {
        const raw = source.substr(offset - 2, length + 2);
        onError(offset - 2, "BAD_DQ_ESCAPE", `Invalid escape sequence ${raw}`);
        return raw;
      }
    }
    exports.resolveFlowScalar = resolveFlowScalar;
  }
});

// node_modules/yaml/dist/compose/compose-scalar.js
var require_compose_scalar = __commonJS({
  "node_modules/yaml/dist/compose/compose-scalar.js"(exports) {
    "use strict";
    var identity = require_identity();
    var Scalar = require_Scalar();
    var resolveBlockScalar = require_resolve_block_scalar();
    var resolveFlowScalar = require_resolve_flow_scalar();
    function composeScalar(ctx, token, tagToken, onError) {
      const { value, type, comment, range } = token.type === "block-scalar" ? resolveBlockScalar.resolveBlockScalar(ctx, token, onError) : resolveFlowScalar.resolveFlowScalar(token, ctx.options.strict, onError);
      const tagName = tagToken ? ctx.directives.tagName(tagToken.source, (msg) => onError(tagToken, "TAG_RESOLVE_FAILED", msg)) : null;
      let tag;
      if (ctx.options.stringKeys && ctx.atKey) {
        tag = ctx.schema[identity.SCALAR];
      } else if (tagName)
        tag = findScalarTagByName(ctx.schema, value, tagName, tagToken, onError);
      else if (token.type === "scalar")
        tag = findScalarTagByTest(ctx, value, token, onError);
      else
        tag = ctx.schema[identity.SCALAR];
      let scalar;
      try {
        const res = tag.resolve(value, (msg) => onError(tagToken ?? token, "TAG_RESOLVE_FAILED", msg), ctx.options);
        scalar = identity.isScalar(res) ? res : new Scalar.Scalar(res);
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        onError(tagToken ?? token, "TAG_RESOLVE_FAILED", msg);
        scalar = new Scalar.Scalar(value);
      }
      scalar.range = range;
      scalar.source = value;
      if (type)
        scalar.type = type;
      if (tagName)
        scalar.tag = tagName;
      if (tag.format)
        scalar.format = tag.format;
      if (comment)
        scalar.comment = comment;
      return scalar;
    }
    function findScalarTagByName(schema, value, tagName, tagToken, onError) {
      if (tagName === "!")
        return schema[identity.SCALAR];
      const matchWithTest = [];
      for (const tag of schema.tags) {
        if (!tag.collection && tag.tag === tagName) {
          if (tag.default && tag.test)
            matchWithTest.push(tag);
          else
            return tag;
        }
      }
      for (const tag of matchWithTest)
        if (tag.test?.test(value))
          return tag;
      const kt = schema.knownTags[tagName];
      if (kt && !kt.collection) {
        schema.tags.push(Object.assign({}, kt, { default: false, test: void 0 }));
        return kt;
      }
      onError(tagToken, "TAG_RESOLVE_FAILED", `Unresolved tag: ${tagName}`, tagName !== "tag:yaml.org,2002:str");
      return schema[identity.SCALAR];
    }
    function findScalarTagByTest({ atKey, directives, schema }, value, token, onError) {
      const tag = schema.tags.find((tag2) => (tag2.default === true || atKey && tag2.default === "key") && tag2.test?.test(value)) || schema[identity.SCALAR];
      if (schema.compat) {
        const compat = schema.compat.find((tag2) => tag2.default && tag2.test?.test(value)) ?? schema[identity.SCALAR];
        if (tag.tag !== compat.tag) {
          const ts = directives.tagString(tag.tag);
          const cs = directives.tagString(compat.tag);
          const msg = `Value may be parsed as either ${ts} or ${cs}`;
          onError(token, "TAG_RESOLVE_FAILED", msg, true);
        }
      }
      return tag;
    }
    exports.composeScalar = composeScalar;
  }
});

// node_modules/yaml/dist/compose/util-empty-scalar-position.js
var require_util_empty_scalar_position = __commonJS({
  "node_modules/yaml/dist/compose/util-empty-scalar-position.js"(exports) {
    "use strict";
    function emptyScalarPosition(offset, before, pos) {
      if (before) {
        pos ?? (pos = before.length);
        for (let i = pos - 1; i >= 0; --i) {
          let st = before[i];
          switch (st.type) {
            case "space":
            case "comment":
            case "newline":
              offset -= st.source.length;
              continue;
          }
          st = before[++i];
          while (st?.type === "space") {
            offset += st.source.length;
            st = before[++i];
          }
          break;
        }
      }
      return offset;
    }
    exports.emptyScalarPosition = emptyScalarPosition;
  }
});

// node_modules/yaml/dist/compose/compose-node.js
var require_compose_node = __commonJS({
  "node_modules/yaml/dist/compose/compose-node.js"(exports) {
    "use strict";
    var Alias = require_Alias();
    var identity = require_identity();
    var composeCollection = require_compose_collection();
    var composeScalar = require_compose_scalar();
    var resolveEnd = require_resolve_end();
    var utilEmptyScalarPosition = require_util_empty_scalar_position();
    var CN = { composeNode, composeEmptyNode };
    function composeNode(ctx, token, props, onError) {
      const atKey = ctx.atKey;
      const { spaceBefore, comment, anchor, tag } = props;
      let node;
      let isSrcToken = true;
      switch (token.type) {
        case "alias":
          node = composeAlias(ctx, token, onError);
          if (anchor || tag)
            onError(token, "ALIAS_PROPS", "An alias node must not specify any properties");
          break;
        case "scalar":
        case "single-quoted-scalar":
        case "double-quoted-scalar":
        case "block-scalar":
          node = composeScalar.composeScalar(ctx, token, tag, onError);
          if (anchor)
            node.anchor = anchor.source.substring(1);
          break;
        case "block-map":
        case "block-seq":
        case "flow-collection":
          try {
            node = composeCollection.composeCollection(CN, ctx, token, props, onError);
            if (anchor)
              node.anchor = anchor.source.substring(1);
          } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            onError(token, "RESOURCE_EXHAUSTION", message);
          }
          break;
        default: {
          const message = token.type === "error" ? token.message : `Unsupported token (type: ${token.type})`;
          onError(token, "UNEXPECTED_TOKEN", message);
          isSrcToken = false;
        }
      }
      node ?? (node = composeEmptyNode(ctx, token.offset, void 0, null, props, onError));
      if (anchor && node.anchor === "")
        onError(anchor, "BAD_ALIAS", "Anchor cannot be an empty string");
      if (atKey && ctx.options.stringKeys && (!identity.isScalar(node) || typeof node.value !== "string" || node.tag && node.tag !== "tag:yaml.org,2002:str")) {
        const msg = "With stringKeys, all keys must be strings";
        onError(tag ?? token, "NON_STRING_KEY", msg);
      }
      if (spaceBefore)
        node.spaceBefore = true;
      if (comment) {
        if (token.type === "scalar" && token.source === "")
          node.comment = comment;
        else
          node.commentBefore = comment;
      }
      if (ctx.options.keepSourceTokens && isSrcToken)
        node.srcToken = token;
      return node;
    }
    function composeEmptyNode(ctx, offset, before, pos, { spaceBefore, comment, anchor, tag, end }, onError) {
      const token = {
        type: "scalar",
        offset: utilEmptyScalarPosition.emptyScalarPosition(offset, before, pos),
        indent: -1,
        source: ""
      };
      const node = composeScalar.composeScalar(ctx, token, tag, onError);
      if (anchor) {
        node.anchor = anchor.source.substring(1);
        if (node.anchor === "")
          onError(anchor, "BAD_ALIAS", "Anchor cannot be an empty string");
      }
      if (spaceBefore)
        node.spaceBefore = true;
      if (comment) {
        node.comment = comment;
        node.range[2] = end;
      }
      return node;
    }
    function composeAlias({ options }, { offset, source, end }, onError) {
      const alias = new Alias.Alias(source.substring(1));
      if (alias.source === "")
        onError(offset, "BAD_ALIAS", "Alias cannot be an empty string");
      if (alias.source.endsWith(":"))
        onError(offset + source.length - 1, "BAD_ALIAS", "Alias ending in : is ambiguous", true);
      const valueEnd = offset + source.length;
      const re = resolveEnd.resolveEnd(end, valueEnd, options.strict, onError);
      alias.range = [offset, valueEnd, re.offset];
      if (re.comment)
        alias.comment = re.comment;
      return alias;
    }
    exports.composeEmptyNode = composeEmptyNode;
    exports.composeNode = composeNode;
  }
});

// node_modules/yaml/dist/compose/compose-doc.js
var require_compose_doc = __commonJS({
  "node_modules/yaml/dist/compose/compose-doc.js"(exports) {
    "use strict";
    var Document = require_Document();
    var composeNode = require_compose_node();
    var resolveEnd = require_resolve_end();
    var resolveProps = require_resolve_props();
    function composeDoc(options, directives, { offset, start, value, end }, onError) {
      const opts = Object.assign({ _directives: directives }, options);
      const doc = new Document.Document(void 0, opts);
      const ctx = {
        atKey: false,
        atRoot: true,
        directives: doc.directives,
        options: doc.options,
        schema: doc.schema
      };
      const props = resolveProps.resolveProps(start, {
        indicator: "doc-start",
        next: value ?? end?.[0],
        offset,
        onError,
        parentIndent: 0,
        startOnNewline: true
      });
      if (props.found) {
        doc.directives.docStart = true;
        if (value && (value.type === "block-map" || value.type === "block-seq") && !props.hasNewline)
          onError(props.end, "MISSING_CHAR", "Block collection cannot start on same line with directives-end marker");
      }
      doc.contents = value ? composeNode.composeNode(ctx, value, props, onError) : composeNode.composeEmptyNode(ctx, props.end, start, null, props, onError);
      const contentEnd = doc.contents.range[2];
      const re = resolveEnd.resolveEnd(end, contentEnd, false, onError);
      if (re.comment)
        doc.comment = re.comment;
      doc.range = [offset, contentEnd, re.offset];
      return doc;
    }
    exports.composeDoc = composeDoc;
  }
});

// node_modules/yaml/dist/compose/composer.js
var require_composer = __commonJS({
  "node_modules/yaml/dist/compose/composer.js"(exports) {
    "use strict";
    var node_process = __require("process");
    var directives = require_directives();
    var Document = require_Document();
    var errors = require_errors();
    var identity = require_identity();
    var composeDoc = require_compose_doc();
    var resolveEnd = require_resolve_end();
    function getErrorPos(src) {
      if (typeof src === "number")
        return [src, src + 1];
      if (Array.isArray(src))
        return src.length === 2 ? src : [src[0], src[1]];
      const { offset, source } = src;
      return [offset, offset + (typeof source === "string" ? source.length : 1)];
    }
    function parsePrelude(prelude) {
      let comment = "";
      let atComment = false;
      let afterEmptyLine = false;
      for (let i = 0; i < prelude.length; ++i) {
        const source = prelude[i];
        switch (source[0]) {
          case "#":
            comment += (comment === "" ? "" : afterEmptyLine ? "\n\n" : "\n") + (source.substring(1) || " ");
            atComment = true;
            afterEmptyLine = false;
            break;
          case "%":
            if (prelude[i + 1]?.[0] !== "#")
              i += 1;
            atComment = false;
            break;
          default:
            if (!atComment)
              afterEmptyLine = true;
            atComment = false;
        }
      }
      return { comment, afterEmptyLine };
    }
    var Composer = class {
      constructor(options = {}) {
        this.doc = null;
        this.atDirectives = false;
        this.prelude = [];
        this.errors = [];
        this.warnings = [];
        this.onError = (source, code, message, warning) => {
          const pos = getErrorPos(source);
          if (warning)
            this.warnings.push(new errors.YAMLWarning(pos, code, message));
          else
            this.errors.push(new errors.YAMLParseError(pos, code, message));
        };
        this.directives = new directives.Directives({ version: options.version || "1.2" });
        this.options = options;
      }
      decorate(doc, afterDoc) {
        const { comment, afterEmptyLine } = parsePrelude(this.prelude);
        if (comment) {
          const dc = doc.contents;
          if (afterDoc) {
            doc.comment = doc.comment ? `${doc.comment}
${comment}` : comment;
          } else if (afterEmptyLine || doc.directives.docStart || !dc) {
            doc.commentBefore = comment;
          } else if (identity.isCollection(dc) && !dc.flow && dc.items.length > 0) {
            let it = dc.items[0];
            if (identity.isPair(it))
              it = it.key;
            const cb = it.commentBefore;
            it.commentBefore = cb ? `${comment}
${cb}` : comment;
          } else {
            const cb = dc.commentBefore;
            dc.commentBefore = cb ? `${comment}
${cb}` : comment;
          }
        }
        if (afterDoc) {
          for (let i = 0; i < this.errors.length; ++i)
            doc.errors.push(this.errors[i]);
          for (let i = 0; i < this.warnings.length; ++i)
            doc.warnings.push(this.warnings[i]);
        } else {
          doc.errors = this.errors;
          doc.warnings = this.warnings;
        }
        this.prelude = [];
        this.errors = [];
        this.warnings = [];
      }
      /**
       * Current stream status information.
       *
       * Mostly useful at the end of input for an empty stream.
       */
      streamInfo() {
        return {
          comment: parsePrelude(this.prelude).comment,
          directives: this.directives,
          errors: this.errors,
          warnings: this.warnings
        };
      }
      /**
       * Compose tokens into documents.
       *
       * @param forceDoc - If the stream contains no document, still emit a final document including any comments and directives that would be applied to a subsequent document.
       * @param endOffset - Should be set if `forceDoc` is also set, to set the document range end and to indicate errors correctly.
       */
      *compose(tokens, forceDoc = false, endOffset = -1) {
        for (const token of tokens)
          yield* this.next(token);
        yield* this.end(forceDoc, endOffset);
      }
      /** Advance the composer by one CST token. */
      *next(token) {
        if (node_process.env.LOG_STREAM)
          console.dir(token, { depth: null });
        switch (token.type) {
          case "directive":
            this.directives.add(token.source, (offset, message, warning) => {
              const pos = getErrorPos(token);
              pos[0] += offset;
              this.onError(pos, "BAD_DIRECTIVE", message, warning);
            });
            this.prelude.push(token.source);
            this.atDirectives = true;
            break;
          case "document": {
            const doc = composeDoc.composeDoc(this.options, this.directives, token, this.onError);
            if (this.atDirectives && !doc.directives.docStart)
              this.onError(token, "MISSING_CHAR", "Missing directives-end/doc-start indicator line");
            this.decorate(doc, false);
            if (this.doc)
              yield this.doc;
            this.doc = doc;
            this.atDirectives = false;
            break;
          }
          case "byte-order-mark":
          case "space":
            break;
          case "comment":
          case "newline":
            this.prelude.push(token.source);
            break;
          case "error": {
            const msg = token.source ? `${token.message}: ${JSON.stringify(token.source)}` : token.message;
            const error = new errors.YAMLParseError(getErrorPos(token), "UNEXPECTED_TOKEN", msg);
            if (this.atDirectives || !this.doc)
              this.errors.push(error);
            else
              this.doc.errors.push(error);
            break;
          }
          case "doc-end": {
            if (!this.doc) {
              const msg = "Unexpected doc-end without preceding document";
              this.errors.push(new errors.YAMLParseError(getErrorPos(token), "UNEXPECTED_TOKEN", msg));
              break;
            }
            this.doc.directives.docEnd = true;
            const end = resolveEnd.resolveEnd(token.end, token.offset + token.source.length, this.doc.options.strict, this.onError);
            this.decorate(this.doc, true);
            if (end.comment) {
              const dc = this.doc.comment;
              this.doc.comment = dc ? `${dc}
${end.comment}` : end.comment;
            }
            this.doc.range[2] = end.offset;
            break;
          }
          default:
            this.errors.push(new errors.YAMLParseError(getErrorPos(token), "UNEXPECTED_TOKEN", `Unsupported token ${token.type}`));
        }
      }
      /**
       * Call at end of input to yield any remaining document.
       *
       * @param forceDoc - If the stream contains no document, still emit a final document including any comments and directives that would be applied to a subsequent document.
       * @param endOffset - Should be set if `forceDoc` is also set, to set the document range end and to indicate errors correctly.
       */
      *end(forceDoc = false, endOffset = -1) {
        if (this.doc) {
          this.decorate(this.doc, true);
          yield this.doc;
          this.doc = null;
        } else if (forceDoc) {
          const opts = Object.assign({ _directives: this.directives }, this.options);
          const doc = new Document.Document(void 0, opts);
          if (this.atDirectives)
            this.onError(endOffset, "MISSING_CHAR", "Missing directives-end indicator line");
          doc.range = [0, endOffset, endOffset];
          this.decorate(doc, false);
          yield doc;
        }
      }
    };
    exports.Composer = Composer;
  }
});

// node_modules/yaml/dist/parse/cst-scalar.js
var require_cst_scalar = __commonJS({
  "node_modules/yaml/dist/parse/cst-scalar.js"(exports) {
    "use strict";
    var resolveBlockScalar = require_resolve_block_scalar();
    var resolveFlowScalar = require_resolve_flow_scalar();
    var errors = require_errors();
    var stringifyString = require_stringifyString();
    function resolveAsScalar(token, strict = true, onError) {
      if (token) {
        const _onError = (pos, code, message) => {
          const offset = typeof pos === "number" ? pos : Array.isArray(pos) ? pos[0] : pos.offset;
          if (onError)
            onError(offset, code, message);
          else
            throw new errors.YAMLParseError([offset, offset + 1], code, message);
        };
        switch (token.type) {
          case "scalar":
          case "single-quoted-scalar":
          case "double-quoted-scalar":
            return resolveFlowScalar.resolveFlowScalar(token, strict, _onError);
          case "block-scalar":
            return resolveBlockScalar.resolveBlockScalar({ options: { strict } }, token, _onError);
        }
      }
      return null;
    }
    function createScalarToken(value, context) {
      const { implicitKey = false, indent, inFlow = false, offset = -1, type = "PLAIN" } = context;
      const source = stringifyString.stringifyString({ type, value }, {
        implicitKey,
        indent: indent > 0 ? " ".repeat(indent) : "",
        inFlow,
        options: { blockQuote: true, lineWidth: -1 }
      });
      const end = context.end ?? [
        { type: "newline", offset: -1, indent, source: "\n" }
      ];
      switch (source[0]) {
        case "|":
        case ">": {
          const he = source.indexOf("\n");
          const head = source.substring(0, he);
          const body = source.substring(he + 1) + "\n";
          const props = [
            { type: "block-scalar-header", offset, indent, source: head }
          ];
          if (!addEndtoBlockProps(props, end))
            props.push({ type: "newline", offset: -1, indent, source: "\n" });
          return { type: "block-scalar", offset, indent, props, source: body };
        }
        case '"':
          return { type: "double-quoted-scalar", offset, indent, source, end };
        case "'":
          return { type: "single-quoted-scalar", offset, indent, source, end };
        default:
          return { type: "scalar", offset, indent, source, end };
      }
    }
    function setScalarValue(token, value, context = {}) {
      let { afterKey = false, implicitKey = false, inFlow = false, type } = context;
      let indent = "indent" in token ? token.indent : null;
      if (afterKey && typeof indent === "number")
        indent += 2;
      if (!type)
        switch (token.type) {
          case "single-quoted-scalar":
            type = "QUOTE_SINGLE";
            break;
          case "double-quoted-scalar":
            type = "QUOTE_DOUBLE";
            break;
          case "block-scalar": {
            const header = token.props[0];
            if (header.type !== "block-scalar-header")
              throw new Error("Invalid block scalar header");
            type = header.source[0] === ">" ? "BLOCK_FOLDED" : "BLOCK_LITERAL";
            break;
          }
          default:
            type = "PLAIN";
        }
      const source = stringifyString.stringifyString({ type, value }, {
        implicitKey: implicitKey || indent === null,
        indent: indent !== null && indent > 0 ? " ".repeat(indent) : "",
        inFlow,
        options: { blockQuote: true, lineWidth: -1 }
      });
      switch (source[0]) {
        case "|":
        case ">":
          setBlockScalarValue(token, source);
          break;
        case '"':
          setFlowScalarValue(token, source, "double-quoted-scalar");
          break;
        case "'":
          setFlowScalarValue(token, source, "single-quoted-scalar");
          break;
        default:
          setFlowScalarValue(token, source, "scalar");
      }
    }
    function setBlockScalarValue(token, source) {
      const he = source.indexOf("\n");
      const head = source.substring(0, he);
      const body = source.substring(he + 1) + "\n";
      if (token.type === "block-scalar") {
        const header = token.props[0];
        if (header.type !== "block-scalar-header")
          throw new Error("Invalid block scalar header");
        header.source = head;
        token.source = body;
      } else {
        const { offset } = token;
        const indent = "indent" in token ? token.indent : -1;
        const props = [
          { type: "block-scalar-header", offset, indent, source: head }
        ];
        if (!addEndtoBlockProps(props, "end" in token ? token.end : void 0))
          props.push({ type: "newline", offset: -1, indent, source: "\n" });
        for (const key of Object.keys(token))
          if (key !== "type" && key !== "offset")
            delete token[key];
        Object.assign(token, { type: "block-scalar", indent, props, source: body });
      }
    }
    function addEndtoBlockProps(props, end) {
      if (end)
        for (const st of end)
          switch (st.type) {
            case "space":
            case "comment":
              props.push(st);
              break;
            case "newline":
              props.push(st);
              return true;
          }
      return false;
    }
    function setFlowScalarValue(token, source, type) {
      switch (token.type) {
        case "scalar":
        case "double-quoted-scalar":
        case "single-quoted-scalar":
          token.type = type;
          token.source = source;
          break;
        case "block-scalar": {
          const end = token.props.slice(1);
          let oa = source.length;
          if (token.props[0].type === "block-scalar-header")
            oa -= token.props[0].source.length;
          for (const tok of end)
            tok.offset += oa;
          delete token.props;
          Object.assign(token, { type, source, end });
          break;
        }
        case "block-map":
        case "block-seq": {
          const offset = token.offset + source.length;
          const nl = { type: "newline", offset, indent: token.indent, source: "\n" };
          delete token.items;
          Object.assign(token, { type, source, end: [nl] });
          break;
        }
        default: {
          const indent = "indent" in token ? token.indent : -1;
          const end = "end" in token && Array.isArray(token.end) ? token.end.filter((st) => st.type === "space" || st.type === "comment" || st.type === "newline") : [];
          for (const key of Object.keys(token))
            if (key !== "type" && key !== "offset")
              delete token[key];
          Object.assign(token, { type, indent, source, end });
        }
      }
    }
    exports.createScalarToken = createScalarToken;
    exports.resolveAsScalar = resolveAsScalar;
    exports.setScalarValue = setScalarValue;
  }
});

// node_modules/yaml/dist/parse/cst-stringify.js
var require_cst_stringify = __commonJS({
  "node_modules/yaml/dist/parse/cst-stringify.js"(exports) {
    "use strict";
    var stringify = (cst) => "type" in cst ? stringifyToken(cst) : stringifyItem(cst);
    function stringifyToken(token) {
      switch (token.type) {
        case "block-scalar": {
          let res = "";
          for (const tok of token.props)
            res += stringifyToken(tok);
          return res + token.source;
        }
        case "block-map":
        case "block-seq": {
          let res = "";
          for (const item of token.items)
            res += stringifyItem(item);
          return res;
        }
        case "flow-collection": {
          let res = token.start.source;
          for (const item of token.items)
            res += stringifyItem(item);
          for (const st of token.end)
            res += st.source;
          return res;
        }
        case "document": {
          let res = stringifyItem(token);
          if (token.end)
            for (const st of token.end)
              res += st.source;
          return res;
        }
        default: {
          let res = token.source;
          if ("end" in token && token.end)
            for (const st of token.end)
              res += st.source;
          return res;
        }
      }
    }
    function stringifyItem({ start, key, sep, value }) {
      let res = "";
      for (const st of start)
        res += st.source;
      if (key)
        res += stringifyToken(key);
      if (sep)
        for (const st of sep)
          res += st.source;
      if (value)
        res += stringifyToken(value);
      return res;
    }
    exports.stringify = stringify;
  }
});

// node_modules/yaml/dist/parse/cst-visit.js
var require_cst_visit = __commonJS({
  "node_modules/yaml/dist/parse/cst-visit.js"(exports) {
    "use strict";
    var BREAK = /* @__PURE__ */ Symbol("break visit");
    var SKIP = /* @__PURE__ */ Symbol("skip children");
    var REMOVE = /* @__PURE__ */ Symbol("remove item");
    function visit(cst, visitor) {
      if ("type" in cst && cst.type === "document")
        cst = { start: cst.start, value: cst.value };
      _visit(Object.freeze([]), cst, visitor);
    }
    visit.BREAK = BREAK;
    visit.SKIP = SKIP;
    visit.REMOVE = REMOVE;
    visit.itemAtPath = (cst, path17) => {
      let item = cst;
      for (const [field2, index] of path17) {
        const tok = item?.[field2];
        if (tok && "items" in tok) {
          item = tok.items[index];
        } else
          return void 0;
      }
      return item;
    };
    visit.parentCollection = (cst, path17) => {
      const parent = visit.itemAtPath(cst, path17.slice(0, -1));
      const field2 = path17[path17.length - 1][0];
      const coll = parent?.[field2];
      if (coll && "items" in coll)
        return coll;
      throw new Error("Parent collection not found");
    };
    function _visit(path17, item, visitor) {
      let ctrl = visitor(item, path17);
      if (typeof ctrl === "symbol")
        return ctrl;
      for (const field2 of ["key", "value"]) {
        const token = item[field2];
        if (token && "items" in token) {
          for (let i = 0; i < token.items.length; ++i) {
            const ci = _visit(Object.freeze(path17.concat([[field2, i]])), token.items[i], visitor);
            if (typeof ci === "number")
              i = ci - 1;
            else if (ci === BREAK)
              return BREAK;
            else if (ci === REMOVE) {
              token.items.splice(i, 1);
              i -= 1;
            }
          }
          if (typeof ctrl === "function" && field2 === "key")
            ctrl = ctrl(item, path17);
        }
      }
      return typeof ctrl === "function" ? ctrl(item, path17) : ctrl;
    }
    exports.visit = visit;
  }
});

// node_modules/yaml/dist/parse/cst.js
var require_cst = __commonJS({
  "node_modules/yaml/dist/parse/cst.js"(exports) {
    "use strict";
    var cstScalar = require_cst_scalar();
    var cstStringify = require_cst_stringify();
    var cstVisit = require_cst_visit();
    var BOM = "\uFEFF";
    var DOCUMENT = "";
    var FLOW_END = "";
    var SCALAR = "";
    var isCollection = (token) => !!token && "items" in token;
    var isScalar = (token) => !!token && (token.type === "scalar" || token.type === "single-quoted-scalar" || token.type === "double-quoted-scalar" || token.type === "block-scalar");
    function prettyToken(token) {
      switch (token) {
        case BOM:
          return "<BOM>";
        case DOCUMENT:
          return "<DOC>";
        case FLOW_END:
          return "<FLOW_END>";
        case SCALAR:
          return "<SCALAR>";
        default:
          return JSON.stringify(token);
      }
    }
    function tokenType(source) {
      switch (source) {
        case BOM:
          return "byte-order-mark";
        case DOCUMENT:
          return "doc-mode";
        case FLOW_END:
          return "flow-error-end";
        case SCALAR:
          return "scalar";
        case "---":
          return "doc-start";
        case "...":
          return "doc-end";
        case "":
        case "\n":
        case "\r\n":
          return "newline";
        case "-":
          return "seq-item-ind";
        case "?":
          return "explicit-key-ind";
        case ":":
          return "map-value-ind";
        case "{":
          return "flow-map-start";
        case "}":
          return "flow-map-end";
        case "[":
          return "flow-seq-start";
        case "]":
          return "flow-seq-end";
        case ",":
          return "comma";
      }
      switch (source[0]) {
        case " ":
        case "	":
          return "space";
        case "#":
          return "comment";
        case "%":
          return "directive-line";
        case "*":
          return "alias";
        case "&":
          return "anchor";
        case "!":
          return "tag";
        case "'":
          return "single-quoted-scalar";
        case '"':
          return "double-quoted-scalar";
        case "|":
        case ">":
          return "block-scalar-header";
      }
      return null;
    }
    exports.createScalarToken = cstScalar.createScalarToken;
    exports.resolveAsScalar = cstScalar.resolveAsScalar;
    exports.setScalarValue = cstScalar.setScalarValue;
    exports.stringify = cstStringify.stringify;
    exports.visit = cstVisit.visit;
    exports.BOM = BOM;
    exports.DOCUMENT = DOCUMENT;
    exports.FLOW_END = FLOW_END;
    exports.SCALAR = SCALAR;
    exports.isCollection = isCollection;
    exports.isScalar = isScalar;
    exports.prettyToken = prettyToken;
    exports.tokenType = tokenType;
  }
});

// node_modules/yaml/dist/parse/lexer.js
var require_lexer = __commonJS({
  "node_modules/yaml/dist/parse/lexer.js"(exports) {
    "use strict";
    var cst = require_cst();
    function isEmpty(ch) {
      switch (ch) {
        case void 0:
        case " ":
        case "\n":
        case "\r":
        case "	":
          return true;
        default:
          return false;
      }
    }
    var hexDigits = new Set("0123456789ABCDEFabcdef");
    var tagChars = new Set("0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-#;/?:@&=+$_.!~*'()");
    var flowIndicatorChars = new Set(",[]{}");
    var invalidAnchorChars = new Set(" ,[]{}\n\r	");
    var isNotAnchorChar = (ch) => !ch || invalidAnchorChars.has(ch);
    var Lexer = class {
      constructor() {
        this.atEnd = false;
        this.blockScalarIndent = -1;
        this.blockScalarKeep = false;
        this.buffer = "";
        this.flowKey = false;
        this.flowLevel = 0;
        this.indentNext = 0;
        this.indentValue = 0;
        this.lineEndPos = null;
        this.next = null;
        this.pos = 0;
      }
      /**
       * Generate YAML tokens from the `source` string. If `incomplete`,
       * a part of the last line may be left as a buffer for the next call.
       *
       * @returns A generator of lexical tokens
       */
      *lex(source, incomplete = false) {
        if (source) {
          if (typeof source !== "string")
            throw TypeError("source is not a string");
          this.buffer = this.buffer ? this.buffer + source : source;
          this.lineEndPos = null;
        }
        this.atEnd = !incomplete;
        let next = this.next ?? "stream";
        while (next && (incomplete || this.hasChars(1)))
          next = yield* this.parseNext(next);
      }
      atLineEnd() {
        let i = this.pos;
        let ch = this.buffer[i];
        while (ch === " " || ch === "	")
          ch = this.buffer[++i];
        if (!ch || ch === "#" || ch === "\n")
          return true;
        if (ch === "\r")
          return this.buffer[i + 1] === "\n";
        return false;
      }
      charAt(n) {
        return this.buffer[this.pos + n];
      }
      continueScalar(offset) {
        let ch = this.buffer[offset];
        if (this.indentNext > 0) {
          let indent = 0;
          while (ch === " ")
            ch = this.buffer[++indent + offset];
          if (ch === "\r") {
            const next = this.buffer[indent + offset + 1];
            if (next === "\n" || !next && !this.atEnd)
              return offset + indent + 1;
          }
          return ch === "\n" || indent >= this.indentNext || !ch && !this.atEnd ? offset + indent : -1;
        }
        if (ch === "-" || ch === ".") {
          const dt = this.buffer.substr(offset, 3);
          if ((dt === "---" || dt === "...") && isEmpty(this.buffer[offset + 3]))
            return -1;
        }
        return offset;
      }
      getLine() {
        let end = this.lineEndPos;
        if (typeof end !== "number" || end !== -1 && end < this.pos) {
          end = this.buffer.indexOf("\n", this.pos);
          this.lineEndPos = end;
        }
        if (end === -1)
          return this.atEnd ? this.buffer.substring(this.pos) : null;
        if (this.buffer[end - 1] === "\r")
          end -= 1;
        return this.buffer.substring(this.pos, end);
      }
      hasChars(n) {
        return this.pos + n <= this.buffer.length;
      }
      setNext(state) {
        this.buffer = this.buffer.substring(this.pos);
        this.pos = 0;
        this.lineEndPos = null;
        this.next = state;
        return null;
      }
      peek(n) {
        return this.buffer.substr(this.pos, n);
      }
      *parseNext(next) {
        switch (next) {
          case "stream":
            return yield* this.parseStream();
          case "line-start":
            return yield* this.parseLineStart();
          case "block-start":
            return yield* this.parseBlockStart();
          case "doc":
            return yield* this.parseDocument();
          case "flow":
            return yield* this.parseFlowCollection();
          case "quoted-scalar":
            return yield* this.parseQuotedScalar();
          case "block-scalar":
            return yield* this.parseBlockScalar();
          case "plain-scalar":
            return yield* this.parsePlainScalar();
        }
      }
      *parseStream() {
        let line = this.getLine();
        if (line === null)
          return this.setNext("stream");
        if (line[0] === cst.BOM) {
          yield* this.pushCount(1);
          line = line.substring(1);
        }
        if (line[0] === "%") {
          let dirEnd = line.length;
          let cs = line.indexOf("#");
          while (cs !== -1) {
            const ch = line[cs - 1];
            if (ch === " " || ch === "	") {
              dirEnd = cs - 1;
              break;
            } else {
              cs = line.indexOf("#", cs + 1);
            }
          }
          while (true) {
            const ch = line[dirEnd - 1];
            if (ch === " " || ch === "	")
              dirEnd -= 1;
            else
              break;
          }
          const n = (yield* this.pushCount(dirEnd)) + (yield* this.pushSpaces(true));
          yield* this.pushCount(line.length - n);
          this.pushNewline();
          return "stream";
        }
        if (this.atLineEnd()) {
          const sp = yield* this.pushSpaces(true);
          yield* this.pushCount(line.length - sp);
          yield* this.pushNewline();
          return "stream";
        }
        yield cst.DOCUMENT;
        return yield* this.parseLineStart();
      }
      *parseLineStart() {
        const ch = this.charAt(0);
        if (!ch && !this.atEnd)
          return this.setNext("line-start");
        if (ch === "-" || ch === ".") {
          if (!this.atEnd && !this.hasChars(4))
            return this.setNext("line-start");
          const s = this.peek(3);
          if ((s === "---" || s === "...") && isEmpty(this.charAt(3))) {
            yield* this.pushCount(3);
            this.indentValue = 0;
            this.indentNext = 0;
            return s === "---" ? "doc" : "stream";
          }
        }
        this.indentValue = yield* this.pushSpaces(false);
        if (this.indentNext > this.indentValue && !isEmpty(this.charAt(1)))
          this.indentNext = this.indentValue;
        return yield* this.parseBlockStart();
      }
      *parseBlockStart() {
        const [ch0, ch1] = this.peek(2);
        if (!ch1 && !this.atEnd)
          return this.setNext("block-start");
        if ((ch0 === "-" || ch0 === "?" || ch0 === ":") && isEmpty(ch1)) {
          const n = (yield* this.pushCount(1)) + (yield* this.pushSpaces(true));
          this.indentNext = this.indentValue + 1;
          this.indentValue += n;
          return "block-start";
        }
        return "doc";
      }
      *parseDocument() {
        yield* this.pushSpaces(true);
        const line = this.getLine();
        if (line === null)
          return this.setNext("doc");
        let n = yield* this.pushIndicators();
        switch (line[n]) {
          case "#":
            yield* this.pushCount(line.length - n);
          // fallthrough
          case void 0:
            yield* this.pushNewline();
            return yield* this.parseLineStart();
          case "{":
          case "[":
            yield* this.pushCount(1);
            this.flowKey = false;
            this.flowLevel = 1;
            return "flow";
          case "}":
          case "]":
            yield* this.pushCount(1);
            return "doc";
          case "*":
            yield* this.pushUntil(isNotAnchorChar);
            return "doc";
          case '"':
          case "'":
            return yield* this.parseQuotedScalar();
          case "|":
          case ">":
            n += yield* this.parseBlockScalarHeader();
            n += yield* this.pushSpaces(true);
            yield* this.pushCount(line.length - n);
            yield* this.pushNewline();
            return yield* this.parseBlockScalar();
          default:
            return yield* this.parsePlainScalar();
        }
      }
      *parseFlowCollection() {
        let nl, sp;
        let indent = -1;
        do {
          nl = yield* this.pushNewline();
          if (nl > 0) {
            sp = yield* this.pushSpaces(false);
            this.indentValue = indent = sp;
          } else {
            sp = 0;
          }
          sp += yield* this.pushSpaces(true);
        } while (nl + sp > 0);
        const line = this.getLine();
        if (line === null)
          return this.setNext("flow");
        if (indent !== -1 && indent < this.indentNext && line[0] !== "#" || indent === 0 && (line.startsWith("---") || line.startsWith("...")) && isEmpty(line[3])) {
          const atFlowEndMarker = indent === this.indentNext - 1 && this.flowLevel === 1 && (line[0] === "]" || line[0] === "}");
          if (!atFlowEndMarker) {
            this.flowLevel = 0;
            yield cst.FLOW_END;
            return yield* this.parseLineStart();
          }
        }
        let n = 0;
        while (line[n] === ",") {
          n += yield* this.pushCount(1);
          n += yield* this.pushSpaces(true);
          this.flowKey = false;
        }
        n += yield* this.pushIndicators();
        switch (line[n]) {
          case void 0:
            return "flow";
          case "#":
            yield* this.pushCount(line.length - n);
            return "flow";
          case "{":
          case "[":
            yield* this.pushCount(1);
            this.flowKey = false;
            this.flowLevel += 1;
            return "flow";
          case "}":
          case "]":
            yield* this.pushCount(1);
            this.flowKey = true;
            this.flowLevel -= 1;
            return this.flowLevel ? "flow" : "doc";
          case "*":
            yield* this.pushUntil(isNotAnchorChar);
            return "flow";
          case '"':
          case "'":
            this.flowKey = true;
            return yield* this.parseQuotedScalar();
          case ":": {
            const next = this.charAt(1);
            if (this.flowKey || isEmpty(next) || next === ",") {
              this.flowKey = false;
              yield* this.pushCount(1);
              yield* this.pushSpaces(true);
              return "flow";
            }
          }
          // fallthrough
          default:
            this.flowKey = false;
            return yield* this.parsePlainScalar();
        }
      }
      *parseQuotedScalar() {
        const quote = this.charAt(0);
        let end = this.buffer.indexOf(quote, this.pos + 1);
        if (quote === "'") {
          while (end !== -1 && this.buffer[end + 1] === "'")
            end = this.buffer.indexOf("'", end + 2);
        } else {
          while (end !== -1) {
            let n = 0;
            while (this.buffer[end - 1 - n] === "\\")
              n += 1;
            if (n % 2 === 0)
              break;
            end = this.buffer.indexOf('"', end + 1);
          }
        }
        const qb = this.buffer.substring(0, end);
        let nl = qb.indexOf("\n", this.pos);
        if (nl !== -1) {
          while (nl !== -1) {
            const cs = this.continueScalar(nl + 1);
            if (cs === -1)
              break;
            nl = qb.indexOf("\n", cs);
          }
          if (nl !== -1) {
            end = nl - (qb[nl - 1] === "\r" ? 2 : 1);
          }
        }
        if (end === -1) {
          if (!this.atEnd)
            return this.setNext("quoted-scalar");
          end = this.buffer.length;
        }
        yield* this.pushToIndex(end + 1, false);
        return this.flowLevel ? "flow" : "doc";
      }
      *parseBlockScalarHeader() {
        this.blockScalarIndent = -1;
        this.blockScalarKeep = false;
        let i = this.pos;
        while (true) {
          const ch = this.buffer[++i];
          if (ch === "+")
            this.blockScalarKeep = true;
          else if (ch > "0" && ch <= "9")
            this.blockScalarIndent = Number(ch) - 1;
          else if (ch !== "-")
            break;
        }
        return yield* this.pushUntil((ch) => isEmpty(ch) || ch === "#");
      }
      *parseBlockScalar() {
        let nl = this.pos - 1;
        let indent = 0;
        let ch;
        loop: for (let i2 = this.pos; ch = this.buffer[i2]; ++i2) {
          switch (ch) {
            case " ":
              indent += 1;
              break;
            case "\n":
              nl = i2;
              indent = 0;
              break;
            case "\r": {
              const next = this.buffer[i2 + 1];
              if (!next && !this.atEnd)
                return this.setNext("block-scalar");
              if (next === "\n")
                break;
            }
            // fallthrough
            default:
              break loop;
          }
        }
        if (!ch && !this.atEnd)
          return this.setNext("block-scalar");
        if (indent >= this.indentNext) {
          if (this.blockScalarIndent === -1)
            this.indentNext = indent;
          else {
            this.indentNext = this.blockScalarIndent + (this.indentNext === 0 ? 1 : this.indentNext);
          }
          do {
            const cs = this.continueScalar(nl + 1);
            if (cs === -1)
              break;
            nl = this.buffer.indexOf("\n", cs);
          } while (nl !== -1);
          if (nl === -1) {
            if (!this.atEnd)
              return this.setNext("block-scalar");
            nl = this.buffer.length;
          }
        }
        let i = nl + 1;
        ch = this.buffer[i];
        while (ch === " ")
          ch = this.buffer[++i];
        if (ch === "	") {
          while (ch === "	" || ch === " " || ch === "\r" || ch === "\n")
            ch = this.buffer[++i];
          nl = i - 1;
        } else if (!this.blockScalarKeep) {
          do {
            let i2 = nl - 1;
            let ch2 = this.buffer[i2];
            if (ch2 === "\r")
              ch2 = this.buffer[--i2];
            const lastChar = i2;
            while (ch2 === " ")
              ch2 = this.buffer[--i2];
            if (ch2 === "\n" && i2 >= this.pos && i2 + 1 + indent > lastChar)
              nl = i2;
            else
              break;
          } while (true);
        }
        yield cst.SCALAR;
        yield* this.pushToIndex(nl + 1, true);
        return yield* this.parseLineStart();
      }
      *parsePlainScalar() {
        const inFlow = this.flowLevel > 0;
        let end = this.pos - 1;
        let i = this.pos - 1;
        let ch;
        while (ch = this.buffer[++i]) {
          if (ch === ":") {
            const next = this.buffer[i + 1];
            if (isEmpty(next) || inFlow && flowIndicatorChars.has(next))
              break;
            end = i;
          } else if (isEmpty(ch)) {
            let next = this.buffer[i + 1];
            if (ch === "\r") {
              if (next === "\n") {
                i += 1;
                ch = "\n";
                next = this.buffer[i + 1];
              } else
                end = i;
            }
            if (next === "#" || inFlow && flowIndicatorChars.has(next))
              break;
            if (ch === "\n") {
              const cs = this.continueScalar(i + 1);
              if (cs === -1)
                break;
              i = Math.max(i, cs - 2);
            }
          } else {
            if (inFlow && flowIndicatorChars.has(ch))
              break;
            end = i;
          }
        }
        if (!ch && !this.atEnd)
          return this.setNext("plain-scalar");
        yield cst.SCALAR;
        yield* this.pushToIndex(end + 1, true);
        return inFlow ? "flow" : "doc";
      }
      *pushCount(n) {
        if (n > 0) {
          yield this.buffer.substr(this.pos, n);
          this.pos += n;
          return n;
        }
        return 0;
      }
      *pushToIndex(i, allowEmpty) {
        const s = this.buffer.slice(this.pos, i);
        if (s) {
          yield s;
          this.pos += s.length;
          return s.length;
        } else if (allowEmpty)
          yield "";
        return 0;
      }
      *pushIndicators() {
        let n = 0;
        loop: while (true) {
          switch (this.charAt(0)) {
            case "!":
              n += yield* this.pushTag();
              n += yield* this.pushSpaces(true);
              continue loop;
            case "&":
              n += yield* this.pushUntil(isNotAnchorChar);
              n += yield* this.pushSpaces(true);
              continue loop;
            case "-":
            // this is an error
            case "?":
            // this is an error outside flow collections
            case ":": {
              const inFlow = this.flowLevel > 0;
              const ch1 = this.charAt(1);
              if (isEmpty(ch1) || inFlow && flowIndicatorChars.has(ch1)) {
                if (!inFlow)
                  this.indentNext = this.indentValue + 1;
                else if (this.flowKey)
                  this.flowKey = false;
                n += yield* this.pushCount(1);
                n += yield* this.pushSpaces(true);
                continue loop;
              }
            }
          }
          break loop;
        }
        return n;
      }
      *pushTag() {
        if (this.charAt(1) === "<") {
          let i = this.pos + 2;
          let ch = this.buffer[i];
          while (!isEmpty(ch) && ch !== ">")
            ch = this.buffer[++i];
          return yield* this.pushToIndex(ch === ">" ? i + 1 : i, false);
        } else {
          let i = this.pos + 1;
          let ch = this.buffer[i];
          while (ch) {
            if (tagChars.has(ch))
              ch = this.buffer[++i];
            else if (ch === "%" && hexDigits.has(this.buffer[i + 1]) && hexDigits.has(this.buffer[i + 2])) {
              ch = this.buffer[i += 3];
            } else
              break;
          }
          return yield* this.pushToIndex(i, false);
        }
      }
      *pushNewline() {
        const ch = this.buffer[this.pos];
        if (ch === "\n")
          return yield* this.pushCount(1);
        else if (ch === "\r" && this.charAt(1) === "\n")
          return yield* this.pushCount(2);
        else
          return 0;
      }
      *pushSpaces(allowTabs) {
        let i = this.pos - 1;
        let ch;
        do {
          ch = this.buffer[++i];
        } while (ch === " " || allowTabs && ch === "	");
        const n = i - this.pos;
        if (n > 0) {
          yield this.buffer.substr(this.pos, n);
          this.pos = i;
        }
        return n;
      }
      *pushUntil(test) {
        let i = this.pos;
        let ch = this.buffer[i];
        while (!test(ch))
          ch = this.buffer[++i];
        return yield* this.pushToIndex(i, false);
      }
    };
    exports.Lexer = Lexer;
  }
});

// node_modules/yaml/dist/parse/line-counter.js
var require_line_counter = __commonJS({
  "node_modules/yaml/dist/parse/line-counter.js"(exports) {
    "use strict";
    var LineCounter = class {
      constructor() {
        this.lineStarts = [];
        this.addNewLine = (offset) => this.lineStarts.push(offset);
        this.linePos = (offset) => {
          let low = 0;
          let high = this.lineStarts.length;
          while (low < high) {
            const mid = low + high >> 1;
            if (this.lineStarts[mid] < offset)
              low = mid + 1;
            else
              high = mid;
          }
          if (this.lineStarts[low] === offset)
            return { line: low + 1, col: 1 };
          if (low === 0)
            return { line: 0, col: offset };
          const start = this.lineStarts[low - 1];
          return { line: low, col: offset - start + 1 };
        };
      }
    };
    exports.LineCounter = LineCounter;
  }
});

// node_modules/yaml/dist/parse/parser.js
var require_parser = __commonJS({
  "node_modules/yaml/dist/parse/parser.js"(exports) {
    "use strict";
    var node_process = __require("process");
    var cst = require_cst();
    var lexer = require_lexer();
    function includesToken(list, type) {
      for (let i = 0; i < list.length; ++i)
        if (list[i].type === type)
          return true;
      return false;
    }
    function findNonEmptyIndex(list) {
      for (let i = 0; i < list.length; ++i) {
        switch (list[i].type) {
          case "space":
          case "comment":
          case "newline":
            break;
          default:
            return i;
        }
      }
      return -1;
    }
    function isFlowToken(token) {
      switch (token?.type) {
        case "alias":
        case "scalar":
        case "single-quoted-scalar":
        case "double-quoted-scalar":
        case "flow-collection":
          return true;
        default:
          return false;
      }
    }
    function getPrevProps(parent) {
      switch (parent.type) {
        case "document":
          return parent.start;
        case "block-map": {
          const it = parent.items[parent.items.length - 1];
          return it.sep ?? it.start;
        }
        case "block-seq":
          return parent.items[parent.items.length - 1].start;
        /* istanbul ignore next should not happen */
        default:
          return [];
      }
    }
    function getFirstKeyStartProps(prev) {
      if (prev.length === 0)
        return [];
      let i = prev.length;
      loop: while (--i >= 0) {
        switch (prev[i].type) {
          case "doc-start":
          case "explicit-key-ind":
          case "map-value-ind":
          case "seq-item-ind":
          case "newline":
            break loop;
        }
      }
      while (prev[++i]?.type === "space") {
      }
      return prev.splice(i, prev.length);
    }
    function arrayPushArray(target, source) {
      if (source.length < 1e5)
        Array.prototype.push.apply(target, source);
      else
        for (let i = 0; i < source.length; ++i)
          target.push(source[i]);
    }
    function fixFlowSeqItems(fc) {
      if (fc.start.type === "flow-seq-start") {
        for (const it of fc.items) {
          if (it.sep && !it.value && !includesToken(it.start, "explicit-key-ind") && !includesToken(it.sep, "map-value-ind")) {
            if (it.key)
              it.value = it.key;
            delete it.key;
            if (isFlowToken(it.value)) {
              if (it.value.end)
                arrayPushArray(it.value.end, it.sep);
              else
                it.value.end = it.sep;
            } else
              arrayPushArray(it.start, it.sep);
            delete it.sep;
          }
        }
      }
    }
    var Parser = class {
      /**
       * @param onNewLine - If defined, called separately with the start position of
       *   each new line (in `parse()`, including the start of input).
       */
      constructor(onNewLine) {
        this.atNewLine = true;
        this.atScalar = false;
        this.indent = 0;
        this.offset = 0;
        this.onKeyLine = false;
        this.stack = [];
        this.source = "";
        this.type = "";
        this.lexer = new lexer.Lexer();
        this.onNewLine = onNewLine;
      }
      /**
       * Parse `source` as a YAML stream.
       * If `incomplete`, a part of the last line may be left as a buffer for the next call.
       *
       * Errors are not thrown, but yielded as `{ type: 'error', message }` tokens.
       *
       * @returns A generator of tokens representing each directive, document, and other structure.
       */
      *parse(source, incomplete = false) {
        if (this.onNewLine && this.offset === 0)
          this.onNewLine(0);
        for (const lexeme of this.lexer.lex(source, incomplete))
          yield* this.next(lexeme);
        if (!incomplete)
          yield* this.end();
      }
      /**
       * Advance the parser by the `source` of one lexical token.
       */
      *next(source) {
        this.source = source;
        if (node_process.env.LOG_TOKENS)
          console.log("|", cst.prettyToken(source));
        if (this.atScalar) {
          this.atScalar = false;
          yield* this.step();
          this.offset += source.length;
          return;
        }
        const type = cst.tokenType(source);
        if (!type) {
          const message = `Not a YAML token: ${source}`;
          yield* this.pop({ type: "error", offset: this.offset, message, source });
          this.offset += source.length;
        } else if (type === "scalar") {
          this.atNewLine = false;
          this.atScalar = true;
          this.type = "scalar";
        } else {
          this.type = type;
          yield* this.step();
          switch (type) {
            case "newline":
              this.atNewLine = true;
              this.indent = 0;
              if (this.onNewLine)
                this.onNewLine(this.offset + source.length);
              break;
            case "space":
              if (this.atNewLine && source[0] === " ")
                this.indent += source.length;
              break;
            case "explicit-key-ind":
            case "map-value-ind":
            case "seq-item-ind":
              if (this.atNewLine)
                this.indent += source.length;
              break;
            case "doc-mode":
            case "flow-error-end":
              return;
            default:
              this.atNewLine = false;
          }
          this.offset += source.length;
        }
      }
      /** Call at end of input to push out any remaining constructions */
      *end() {
        while (this.stack.length > 0)
          yield* this.pop();
      }
      get sourceToken() {
        const st = {
          type: this.type,
          offset: this.offset,
          indent: this.indent,
          source: this.source
        };
        return st;
      }
      *step() {
        const top = this.peek(1);
        if (this.type === "doc-end" && top?.type !== "doc-end") {
          while (this.stack.length > 0)
            yield* this.pop();
          this.stack.push({
            type: "doc-end",
            offset: this.offset,
            source: this.source
          });
          return;
        }
        if (!top)
          return yield* this.stream();
        switch (top.type) {
          case "document":
            return yield* this.document(top);
          case "alias":
          case "scalar":
          case "single-quoted-scalar":
          case "double-quoted-scalar":
            return yield* this.scalar(top);
          case "block-scalar":
            return yield* this.blockScalar(top);
          case "block-map":
            return yield* this.blockMap(top);
          case "block-seq":
            return yield* this.blockSequence(top);
          case "flow-collection":
            return yield* this.flowCollection(top);
          case "doc-end":
            return yield* this.documentEnd(top);
        }
        yield* this.pop();
      }
      peek(n) {
        return this.stack[this.stack.length - n];
      }
      *pop(error) {
        const token = error ?? this.stack.pop();
        if (!token) {
          const message = "Tried to pop an empty stack";
          yield { type: "error", offset: this.offset, source: "", message };
        } else if (this.stack.length === 0) {
          yield token;
        } else {
          const top = this.peek(1);
          if (token.type === "block-scalar") {
            token.indent = "indent" in top ? top.indent : 0;
          } else if (token.type === "flow-collection" && top.type === "document") {
            token.indent = 0;
          }
          if (token.type === "flow-collection")
            fixFlowSeqItems(token);
          switch (top.type) {
            case "document":
              top.value = token;
              break;
            case "block-scalar":
              top.props.push(token);
              break;
            case "block-map": {
              const it = top.items[top.items.length - 1];
              if (it.value) {
                top.items.push({ start: [], key: token, sep: [] });
                this.onKeyLine = true;
                return;
              } else if (it.sep) {
                it.value = token;
              } else {
                Object.assign(it, { key: token, sep: [] });
                this.onKeyLine = !it.explicitKey;
                return;
              }
              break;
            }
            case "block-seq": {
              const it = top.items[top.items.length - 1];
              if (it.value)
                top.items.push({ start: [], value: token });
              else
                it.value = token;
              break;
            }
            case "flow-collection": {
              const it = top.items[top.items.length - 1];
              if (!it || it.value)
                top.items.push({ start: [], key: token, sep: [] });
              else if (it.sep)
                it.value = token;
              else
                Object.assign(it, { key: token, sep: [] });
              return;
            }
            /* istanbul ignore next should not happen */
            default:
              yield* this.pop();
              yield* this.pop(token);
          }
          if ((top.type === "document" || top.type === "block-map" || top.type === "block-seq") && (token.type === "block-map" || token.type === "block-seq")) {
            const last = token.items[token.items.length - 1];
            if (last && !last.sep && !last.value && last.start.length > 0 && findNonEmptyIndex(last.start) === -1 && (token.indent === 0 || last.start.every((st) => st.type !== "comment" || st.indent < token.indent))) {
              if (top.type === "document")
                top.end = last.start;
              else
                top.items.push({ start: last.start });
              token.items.splice(-1, 1);
            }
          }
        }
      }
      *stream() {
        switch (this.type) {
          case "directive-line":
            yield { type: "directive", offset: this.offset, source: this.source };
            return;
          case "byte-order-mark":
          case "space":
          case "comment":
          case "newline":
            yield this.sourceToken;
            return;
          case "doc-mode":
          case "doc-start": {
            const doc = {
              type: "document",
              offset: this.offset,
              start: []
            };
            if (this.type === "doc-start")
              doc.start.push(this.sourceToken);
            this.stack.push(doc);
            return;
          }
        }
        yield {
          type: "error",
          offset: this.offset,
          message: `Unexpected ${this.type} token in YAML stream`,
          source: this.source
        };
      }
      *document(doc) {
        if (doc.value)
          return yield* this.lineEnd(doc);
        switch (this.type) {
          case "doc-start": {
            if (findNonEmptyIndex(doc.start) !== -1) {
              yield* this.pop();
              yield* this.step();
            } else
              doc.start.push(this.sourceToken);
            return;
          }
          case "anchor":
          case "tag":
          case "space":
          case "comment":
          case "newline":
            doc.start.push(this.sourceToken);
            return;
        }
        const bv = this.startBlockValue(doc);
        if (bv)
          this.stack.push(bv);
        else {
          yield {
            type: "error",
            offset: this.offset,
            message: `Unexpected ${this.type} token in YAML document`,
            source: this.source
          };
        }
      }
      *scalar(scalar) {
        if (this.type === "map-value-ind") {
          const prev = getPrevProps(this.peek(2));
          const start = getFirstKeyStartProps(prev);
          let sep;
          if (scalar.end) {
            sep = scalar.end;
            sep.push(this.sourceToken);
            delete scalar.end;
          } else
            sep = [this.sourceToken];
          const map = {
            type: "block-map",
            offset: scalar.offset,
            indent: scalar.indent,
            items: [{ start, key: scalar, sep }]
          };
          this.onKeyLine = true;
          this.stack[this.stack.length - 1] = map;
        } else
          yield* this.lineEnd(scalar);
      }
      *blockScalar(scalar) {
        switch (this.type) {
          case "space":
          case "comment":
          case "newline":
            scalar.props.push(this.sourceToken);
            return;
          case "scalar":
            scalar.source = this.source;
            this.atNewLine = true;
            this.indent = 0;
            if (this.onNewLine) {
              let nl = this.source.indexOf("\n") + 1;
              while (nl !== 0) {
                this.onNewLine(this.offset + nl);
                nl = this.source.indexOf("\n", nl) + 1;
              }
            }
            yield* this.pop();
            break;
          /* istanbul ignore next should not happen */
          default:
            yield* this.pop();
            yield* this.step();
        }
      }
      *blockMap(map) {
        const it = map.items[map.items.length - 1];
        switch (this.type) {
          case "newline":
            this.onKeyLine = false;
            if (it.value) {
              const end = "end" in it.value ? it.value.end : void 0;
              const last = Array.isArray(end) ? end[end.length - 1] : void 0;
              if (last?.type === "comment")
                end?.push(this.sourceToken);
              else
                map.items.push({ start: [this.sourceToken] });
            } else if (it.sep) {
              it.sep.push(this.sourceToken);
            } else {
              it.start.push(this.sourceToken);
            }
            return;
          case "space":
          case "comment":
            if (it.value) {
              map.items.push({ start: [this.sourceToken] });
            } else if (it.sep) {
              it.sep.push(this.sourceToken);
            } else {
              if (this.atIndentedComment(it.start, map.indent)) {
                const prev = map.items[map.items.length - 2];
                const end = prev?.value?.end;
                if (Array.isArray(end)) {
                  arrayPushArray(end, it.start);
                  end.push(this.sourceToken);
                  map.items.pop();
                  return;
                }
              }
              it.start.push(this.sourceToken);
            }
            return;
        }
        if (this.indent >= map.indent) {
          const atMapIndent = !this.onKeyLine && this.indent === map.indent;
          const atNextItem = atMapIndent && (it.sep || it.explicitKey) && this.type !== "seq-item-ind";
          let start = [];
          if (atNextItem && it.sep && !it.value) {
            const nl = [];
            for (let i = 0; i < it.sep.length; ++i) {
              const st = it.sep[i];
              switch (st.type) {
                case "newline":
                  nl.push(i);
                  break;
                case "space":
                  break;
                case "comment":
                  if (st.indent > map.indent)
                    nl.length = 0;
                  break;
                default:
                  nl.length = 0;
              }
            }
            if (nl.length >= 2)
              start = it.sep.splice(nl[1]);
          }
          switch (this.type) {
            case "anchor":
            case "tag":
              if (atNextItem || it.value) {
                start.push(this.sourceToken);
                map.items.push({ start });
                this.onKeyLine = true;
              } else if (it.sep) {
                it.sep.push(this.sourceToken);
              } else {
                it.start.push(this.sourceToken);
              }
              return;
            case "explicit-key-ind":
              if (!it.sep && !it.explicitKey) {
                it.start.push(this.sourceToken);
                it.explicitKey = true;
              } else if (atNextItem || it.value) {
                start.push(this.sourceToken);
                map.items.push({ start, explicitKey: true });
              } else {
                this.stack.push({
                  type: "block-map",
                  offset: this.offset,
                  indent: this.indent,
                  items: [{ start: [this.sourceToken], explicitKey: true }]
                });
              }
              this.onKeyLine = true;
              return;
            case "map-value-ind":
              if (it.explicitKey) {
                if (!it.sep) {
                  if (includesToken(it.start, "newline")) {
                    Object.assign(it, { key: null, sep: [this.sourceToken] });
                  } else {
                    const start2 = getFirstKeyStartProps(it.start);
                    this.stack.push({
                      type: "block-map",
                      offset: this.offset,
                      indent: this.indent,
                      items: [{ start: start2, key: null, sep: [this.sourceToken] }]
                    });
                  }
                } else if (it.value) {
                  map.items.push({ start: [], key: null, sep: [this.sourceToken] });
                } else if (includesToken(it.sep, "map-value-ind")) {
                  this.stack.push({
                    type: "block-map",
                    offset: this.offset,
                    indent: this.indent,
                    items: [{ start, key: null, sep: [this.sourceToken] }]
                  });
                } else if (isFlowToken(it.key) && !includesToken(it.sep, "newline")) {
                  const start2 = getFirstKeyStartProps(it.start);
                  const key = it.key;
                  const sep = it.sep;
                  sep.push(this.sourceToken);
                  delete it.key;
                  delete it.sep;
                  this.stack.push({
                    type: "block-map",
                    offset: this.offset,
                    indent: this.indent,
                    items: [{ start: start2, key, sep }]
                  });
                } else if (start.length > 0) {
                  it.sep = it.sep.concat(start, this.sourceToken);
                } else {
                  it.sep.push(this.sourceToken);
                }
              } else {
                if (!it.sep) {
                  Object.assign(it, { key: null, sep: [this.sourceToken] });
                } else if (it.value || atNextItem) {
                  map.items.push({ start, key: null, sep: [this.sourceToken] });
                } else if (includesToken(it.sep, "map-value-ind")) {
                  this.stack.push({
                    type: "block-map",
                    offset: this.offset,
                    indent: this.indent,
                    items: [{ start: [], key: null, sep: [this.sourceToken] }]
                  });
                } else {
                  it.sep.push(this.sourceToken);
                }
              }
              this.onKeyLine = true;
              return;
            case "alias":
            case "scalar":
            case "single-quoted-scalar":
            case "double-quoted-scalar": {
              const fs16 = this.flowScalar(this.type);
              if (atNextItem || it.value) {
                map.items.push({ start, key: fs16, sep: [] });
                this.onKeyLine = true;
              } else if (it.sep) {
                this.stack.push(fs16);
              } else {
                Object.assign(it, { key: fs16, sep: [] });
                this.onKeyLine = true;
              }
              return;
            }
            default: {
              const bv = this.startBlockValue(map);
              if (bv) {
                if (bv.type === "block-seq") {
                  if (!it.explicitKey && it.sep && !includesToken(it.sep, "newline")) {
                    yield* this.pop({
                      type: "error",
                      offset: this.offset,
                      message: "Unexpected block-seq-ind on same line with key",
                      source: this.source
                    });
                    return;
                  }
                } else if (atMapIndent) {
                  map.items.push({ start });
                }
                this.stack.push(bv);
                return;
              }
            }
          }
        }
        yield* this.pop();
        yield* this.step();
      }
      *blockSequence(seq) {
        const it = seq.items[seq.items.length - 1];
        switch (this.type) {
          case "newline":
            if (it.value) {
              const end = "end" in it.value ? it.value.end : void 0;
              const last = Array.isArray(end) ? end[end.length - 1] : void 0;
              if (last?.type === "comment")
                end?.push(this.sourceToken);
              else
                seq.items.push({ start: [this.sourceToken] });
            } else
              it.start.push(this.sourceToken);
            return;
          case "space":
          case "comment":
            if (it.value)
              seq.items.push({ start: [this.sourceToken] });
            else {
              if (this.atIndentedComment(it.start, seq.indent)) {
                const prev = seq.items[seq.items.length - 2];
                const end = prev?.value?.end;
                if (Array.isArray(end)) {
                  arrayPushArray(end, it.start);
                  end.push(this.sourceToken);
                  seq.items.pop();
                  return;
                }
              }
              it.start.push(this.sourceToken);
            }
            return;
          case "anchor":
          case "tag":
            if (it.value || this.indent <= seq.indent)
              break;
            it.start.push(this.sourceToken);
            return;
          case "seq-item-ind":
            if (this.indent !== seq.indent)
              break;
            if (it.value || includesToken(it.start, "seq-item-ind"))
              seq.items.push({ start: [this.sourceToken] });
            else
              it.start.push(this.sourceToken);
            return;
        }
        if (this.indent > seq.indent) {
          const bv = this.startBlockValue(seq);
          if (bv) {
            this.stack.push(bv);
            return;
          }
        }
        yield* this.pop();
        yield* this.step();
      }
      *flowCollection(fc) {
        const it = fc.items[fc.items.length - 1];
        if (this.type === "flow-error-end") {
          let top;
          do {
            yield* this.pop();
            top = this.peek(1);
          } while (top?.type === "flow-collection");
        } else if (fc.end.length === 0) {
          switch (this.type) {
            case "comma":
            case "explicit-key-ind":
              if (!it || it.sep)
                fc.items.push({ start: [this.sourceToken] });
              else
                it.start.push(this.sourceToken);
              return;
            case "map-value-ind":
              if (!it || it.value)
                fc.items.push({ start: [], key: null, sep: [this.sourceToken] });
              else if (it.sep)
                it.sep.push(this.sourceToken);
              else
                Object.assign(it, { key: null, sep: [this.sourceToken] });
              return;
            case "space":
            case "comment":
            case "newline":
            case "anchor":
            case "tag":
              if (!it || it.value)
                fc.items.push({ start: [this.sourceToken] });
              else if (it.sep)
                it.sep.push(this.sourceToken);
              else
                it.start.push(this.sourceToken);
              return;
            case "alias":
            case "scalar":
            case "single-quoted-scalar":
            case "double-quoted-scalar": {
              const fs16 = this.flowScalar(this.type);
              if (!it || it.value)
                fc.items.push({ start: [], key: fs16, sep: [] });
              else if (it.sep)
                this.stack.push(fs16);
              else
                Object.assign(it, { key: fs16, sep: [] });
              return;
            }
            case "flow-map-end":
            case "flow-seq-end":
              fc.end.push(this.sourceToken);
              return;
          }
          const bv = this.startBlockValue(fc);
          if (bv)
            this.stack.push(bv);
          else {
            yield* this.pop();
            yield* this.step();
          }
        } else {
          const parent = this.peek(2);
          if (parent.type === "block-map" && (this.type === "map-value-ind" && parent.indent === fc.indent || this.type === "newline" && !parent.items[parent.items.length - 1].sep)) {
            yield* this.pop();
            yield* this.step();
          } else if (this.type === "map-value-ind" && parent.type !== "flow-collection") {
            const prev = getPrevProps(parent);
            const start = getFirstKeyStartProps(prev);
            fixFlowSeqItems(fc);
            const sep = fc.end.splice(1, fc.end.length);
            sep.push(this.sourceToken);
            const map = {
              type: "block-map",
              offset: fc.offset,
              indent: fc.indent,
              items: [{ start, key: fc, sep }]
            };
            this.onKeyLine = true;
            this.stack[this.stack.length - 1] = map;
          } else {
            yield* this.lineEnd(fc);
          }
        }
      }
      flowScalar(type) {
        if (this.onNewLine) {
          let nl = this.source.indexOf("\n") + 1;
          while (nl !== 0) {
            this.onNewLine(this.offset + nl);
            nl = this.source.indexOf("\n", nl) + 1;
          }
        }
        return {
          type,
          offset: this.offset,
          indent: this.indent,
          source: this.source
        };
      }
      startBlockValue(parent) {
        switch (this.type) {
          case "alias":
          case "scalar":
          case "single-quoted-scalar":
          case "double-quoted-scalar":
            return this.flowScalar(this.type);
          case "block-scalar-header":
            return {
              type: "block-scalar",
              offset: this.offset,
              indent: this.indent,
              props: [this.sourceToken],
              source: ""
            };
          case "flow-map-start":
          case "flow-seq-start":
            return {
              type: "flow-collection",
              offset: this.offset,
              indent: this.indent,
              start: this.sourceToken,
              items: [],
              end: []
            };
          case "seq-item-ind":
            return {
              type: "block-seq",
              offset: this.offset,
              indent: this.indent,
              items: [{ start: [this.sourceToken] }]
            };
          case "explicit-key-ind": {
            this.onKeyLine = true;
            const prev = getPrevProps(parent);
            const start = getFirstKeyStartProps(prev);
            start.push(this.sourceToken);
            return {
              type: "block-map",
              offset: this.offset,
              indent: this.indent,
              items: [{ start, explicitKey: true }]
            };
          }
          case "map-value-ind": {
            this.onKeyLine = true;
            const prev = getPrevProps(parent);
            const start = getFirstKeyStartProps(prev);
            return {
              type: "block-map",
              offset: this.offset,
              indent: this.indent,
              items: [{ start, key: null, sep: [this.sourceToken] }]
            };
          }
        }
        return null;
      }
      atIndentedComment(start, indent) {
        if (this.type !== "comment")
          return false;
        if (this.indent <= indent)
          return false;
        return start.every((st) => st.type === "newline" || st.type === "space");
      }
      *documentEnd(docEnd) {
        if (this.type !== "doc-mode") {
          if (docEnd.end)
            docEnd.end.push(this.sourceToken);
          else
            docEnd.end = [this.sourceToken];
          if (this.type === "newline")
            yield* this.pop();
        }
      }
      *lineEnd(token) {
        switch (this.type) {
          case "comma":
          case "doc-start":
          case "doc-end":
          case "flow-seq-end":
          case "flow-map-end":
          case "map-value-ind":
            yield* this.pop();
            yield* this.step();
            break;
          case "newline":
            this.onKeyLine = false;
          // fallthrough
          case "space":
          case "comment":
          default:
            if (token.end)
              token.end.push(this.sourceToken);
            else
              token.end = [this.sourceToken];
            if (this.type === "newline")
              yield* this.pop();
        }
      }
    };
    exports.Parser = Parser;
  }
});

// node_modules/yaml/dist/public-api.js
var require_public_api = __commonJS({
  "node_modules/yaml/dist/public-api.js"(exports) {
    "use strict";
    var composer = require_composer();
    var Document = require_Document();
    var errors = require_errors();
    var log = require_log();
    var identity = require_identity();
    var lineCounter = require_line_counter();
    var parser = require_parser();
    function parseOptions(options) {
      const prettyErrors = options.prettyErrors !== false;
      const lineCounter$1 = options.lineCounter || prettyErrors && new lineCounter.LineCounter() || null;
      return { lineCounter: lineCounter$1, prettyErrors };
    }
    function parseAllDocuments(source, options = {}) {
      const { lineCounter: lineCounter2, prettyErrors } = parseOptions(options);
      const parser$1 = new parser.Parser(lineCounter2?.addNewLine);
      const composer$1 = new composer.Composer(options);
      const docs = Array.from(composer$1.compose(parser$1.parse(source)));
      if (prettyErrors && lineCounter2)
        for (const doc of docs) {
          doc.errors.forEach(errors.prettifyError(source, lineCounter2));
          doc.warnings.forEach(errors.prettifyError(source, lineCounter2));
        }
      if (docs.length > 0)
        return docs;
      return Object.assign([], { empty: true }, composer$1.streamInfo());
    }
    function parseDocument(source, options = {}) {
      const { lineCounter: lineCounter2, prettyErrors } = parseOptions(options);
      const parser$1 = new parser.Parser(lineCounter2?.addNewLine);
      const composer$1 = new composer.Composer(options);
      let doc = null;
      for (const _doc of composer$1.compose(parser$1.parse(source), true, source.length)) {
        if (!doc)
          doc = _doc;
        else if (doc.options.logLevel !== "silent") {
          doc.errors.push(new errors.YAMLParseError(_doc.range.slice(0, 2), "MULTIPLE_DOCS", "Source contains multiple documents; please use YAML.parseAllDocuments()"));
          break;
        }
      }
      if (prettyErrors && lineCounter2) {
        doc.errors.forEach(errors.prettifyError(source, lineCounter2));
        doc.warnings.forEach(errors.prettifyError(source, lineCounter2));
      }
      return doc;
    }
    function parse(src, reviver, options) {
      let _reviver = void 0;
      if (typeof reviver === "function") {
        _reviver = reviver;
      } else if (options === void 0 && reviver && typeof reviver === "object") {
        options = reviver;
      }
      const doc = parseDocument(src, options);
      if (!doc)
        return null;
      doc.warnings.forEach((warning) => log.warn(doc.options.logLevel, warning));
      if (doc.errors.length > 0) {
        if (doc.options.logLevel !== "silent")
          throw doc.errors[0];
        else
          doc.errors = [];
      }
      return doc.toJS(Object.assign({ reviver: _reviver }, options));
    }
    function stringify(value, replacer, options) {
      let _replacer = null;
      if (typeof replacer === "function" || Array.isArray(replacer)) {
        _replacer = replacer;
      } else if (options === void 0 && replacer) {
        options = replacer;
      }
      if (typeof options === "string")
        options = options.length;
      if (typeof options === "number") {
        const indent = Math.round(options);
        options = indent < 1 ? void 0 : indent > 8 ? { indent: 8 } : { indent };
      }
      if (value === void 0) {
        const { keepUndefined } = options ?? replacer ?? {};
        if (!keepUndefined)
          return void 0;
      }
      if (identity.isDocument(value) && !_replacer)
        return value.toString(options);
      return new Document.Document(value, _replacer, options).toString(options);
    }
    exports.parse = parse;
    exports.parseAllDocuments = parseAllDocuments;
    exports.parseDocument = parseDocument;
    exports.stringify = stringify;
  }
});

// node_modules/yaml/dist/index.js
var require_dist = __commonJS({
  "node_modules/yaml/dist/index.js"(exports) {
    "use strict";
    var composer = require_composer();
    var Document = require_Document();
    var Schema = require_Schema();
    var errors = require_errors();
    var Alias = require_Alias();
    var identity = require_identity();
    var Pair = require_Pair();
    var Scalar = require_Scalar();
    var YAMLMap = require_YAMLMap();
    var YAMLSeq = require_YAMLSeq();
    var cst = require_cst();
    var lexer = require_lexer();
    var lineCounter = require_line_counter();
    var parser = require_parser();
    var publicApi = require_public_api();
    var visit = require_visit();
    exports.Composer = composer.Composer;
    exports.Document = Document.Document;
    exports.Schema = Schema.Schema;
    exports.YAMLError = errors.YAMLError;
    exports.YAMLParseError = errors.YAMLParseError;
    exports.YAMLWarning = errors.YAMLWarning;
    exports.Alias = Alias.Alias;
    exports.isAlias = identity.isAlias;
    exports.isCollection = identity.isCollection;
    exports.isDocument = identity.isDocument;
    exports.isMap = identity.isMap;
    exports.isNode = identity.isNode;
    exports.isPair = identity.isPair;
    exports.isScalar = identity.isScalar;
    exports.isSeq = identity.isSeq;
    exports.Pair = Pair.Pair;
    exports.Scalar = Scalar.Scalar;
    exports.YAMLMap = YAMLMap.YAMLMap;
    exports.YAMLSeq = YAMLSeq.YAMLSeq;
    exports.CST = cst;
    exports.Lexer = lexer.Lexer;
    exports.LineCounter = lineCounter.LineCounter;
    exports.Parser = parser.Parser;
    exports.parse = publicApi.parse;
    exports.parseAllDocuments = publicApi.parseAllDocuments;
    exports.parseDocument = publicApi.parseDocument;
    exports.stringify = publicApi.stringify;
    exports.visit = visit.visit;
    exports.visitAsync = visit.visitAsync;
  }
});

// packages/quay/src/runtime-artifacts.ts
var runtime_artifacts_exports = {};
__export(runtime_artifacts_exports, {
  classifyRuntimeArtifactDirty: () => classifyRuntimeArtifactDirty,
  isRuntimeArtifactPath: () => isRuntimeArtifactPath,
  loadRuntimeArtifactPatterns: () => loadRuntimeArtifactPatterns,
  runtimeArtifactAreaPattern: () => runtimeArtifactAreaPattern,
  runtimeArtifactManifestPath: () => runtimeArtifactManifestPath,
  runtimeArtifactPatternRe: () => runtimeArtifactPatternRe
});
import fs4 from "node:fs";
import path5 from "node:path";
function runtimeArtifactManifestPath(scriptsDir) {
  if (!scriptsDir) return null;
  const candidates = [path5.join(scriptsDir, RUNTIME_ARTIFACT_MANIFEST_BASENAME)];
  if (path5.basename(scriptsDir) === "dist") {
    candidates.push(path5.join(path5.dirname(scriptsDir), RUNTIME_ARTIFACT_MANIFEST_BASENAME));
  }
  for (const c of candidates) if (fs4.existsSync(c)) return c;
  return null;
}
function loadRuntimeArtifactPatterns(scriptsDir) {
  const p = runtimeArtifactManifestPath(scriptsDir);
  if (!p) return null;
  try {
    return fs4.readFileSync(p, "utf8").split(/\r?\n/).map((l) => l.trim()).filter((l) => l !== "" && !l.startsWith("#"));
  } catch {
    return null;
  }
}
function runtimeArtifactPatternRe(pattern) {
  let p = pattern.trim();
  if (p.endsWith("/")) p = p.replace(/\/+$/, "");
  let out = "";
  for (let i = 0; i < p.length; i++) {
    const c = p[i];
    if (c === "*") {
      if (p[i + 1] === "*") {
        i++;
        if (p[i + 1] === "/") {
          i++;
          out += "(?:.*/)?";
        } else {
          out += ".*";
        }
      } else {
        out += "[^/]*";
      }
    } else if (c === "?") {
      out += "[^/]";
    } else if ("\\^$.|+()[]{}".includes(c)) {
      out += "\\" + c;
    } else {
      out += c;
    }
  }
  return new RegExp(`^${out}(?:/.*)?$`);
}
function isRuntimeArtifactPath(relPath, patterns) {
  const p = relPath.replace(/\/+$/, "");
  return patterns.some((pat) => runtimeArtifactPatternRe(pat).test(p));
}
function runtimeArtifactAreaPattern(relPath, patterns) {
  const p = relPath.replace(/\/+$/, "");
  if (p === "") return null;
  for (const pat of patterns) {
    const staticPrefix = pat.split("*")[0].replace(/\/+$/, "");
    if (staticPrefix === "") continue;
    if (staticPrefix === p || staticPrefix.startsWith(p + "/")) return pat;
  }
  return null;
}
function classifyRuntimeArtifactDirty(dirtyPaths, patterns) {
  if (!patterns || patterns.length === 0) return [];
  const hits = [];
  for (const raw of dirtyPaths) {
    const p = raw.replace(/\/+$/, "");
    if (p === "") continue;
    const pattern = patterns.find((pat) => runtimeArtifactPatternRe(pat).test(p)) ?? null;
    const area = pattern ? null : runtimeArtifactAreaPattern(p, patterns);
    if (pattern || area) hits.push({ path: p, pattern, area });
  }
  return hits;
}
var RUNTIME_ARTIFACT_MANIFEST_BASENAME;
var init_runtime_artifacts = __esm({
  "packages/quay/src/runtime-artifacts.ts"() {
    RUNTIME_ARTIFACT_MANIFEST_BASENAME = "quay-runtime-artifacts.txt";
  }
});

// packages/quay/src/core/worktree-namespace.ts
var worktree_namespace_exports = {};
__export(worktree_namespace_exports, {
  DEFAULT_WORKTREE_NAMESPACE_NAME: () => DEFAULT_WORKTREE_NAMESPACE_NAME,
  resolveWorktreeNamespace: () => resolveWorktreeNamespace
});
import fs7 from "node:fs";
import path8 from "node:path";
function readUnifiedConfig(rootAbs) {
  try {
    const raw = fs7.readFileSync(path8.join(rootAbs, ".quay", "config.yml"), "utf8");
    const parsed = import_yaml2.default.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}
function resolveWorktreeNamespace(root) {
  const rootAbs = path8.resolve(root);
  const fallbackDir = path8.join(path8.dirname(rootAbs), DEFAULT_WORKTREE_NAMESPACE_NAME);
  let config = null;
  let configExists = false;
  try {
    configExists = fs7.existsSync(path8.join(rootAbs, ".quay", "config.yml"));
  } catch {
    configExists = false;
  }
  if (configExists) config = readUnifiedConfig(rootAbs);
  const loop = config?.loop;
  const raw = loop && typeof loop === "object" && !Array.isArray(loop) ? loop.worktree_root : void 0;
  if (typeof raw === "string" && raw.trim()) {
    return { dir: path8.resolve(rootAbs, raw.trim()), source: "config", diagnostic: null };
  }
  const why = !configExists ? `no ${".quay/config.yml"} in ${rootAbs}` : config == null ? `${".quay/config.yml"} is unreadable or not a YAML mapping` : raw === void 0 ? `${".quay/config.yml"} has no loop.worktree_root` : `loop.worktree_root is not a non-empty string (${JSON.stringify(raw)})`;
  return {
    dir: fallbackDir,
    source: "fallback",
    diagnostic: `${why} \u2014 falling back to <parent-of-root>/${DEFAULT_WORKTREE_NAMESPACE_NAME} (${fallbackDir})`
  };
}
var import_yaml2, DEFAULT_WORKTREE_NAMESPACE_NAME;
var init_worktree_namespace = __esm({
  "packages/quay/src/core/worktree-namespace.ts"() {
    import_yaml2 = __toESM(require_dist());
    DEFAULT_WORKTREE_NAMESPACE_NAME = "quay-worktrees";
  }
});

// packages/quay/src/kernel/start-end-like.ts
var start_end_like_exports = {};
__export(start_end_like_exports, {
  isEndLike: () => isEndLike,
  isStartLike: () => isStartLike
});
function isStartLike(e) {
  if (!e || !e.timing) return false;
  if (e.eventKind === "start") return true;
  return e.timing.startedAtMs != null && e.timing.endedAtMs == null;
}
function isEndLike(e) {
  if (!e || !e.timing) return false;
  if (e.eventKind === "end") return true;
  return e.timing.endedAtMs != null;
}
var init_start_end_like = __esm({
  "packages/quay/src/kernel/start-end-like.ts"() {
  }
});

// .tmp-dist-publish-worktrees/publish-5xBrmt/scripts/suite-evidence-report.ts
import fs15 from "node:fs";
import path16 from "node:path";

// .tmp-dist-publish-worktrees/publish-5xBrmt/scripts/gate-script-base.ts
import path from "node:path";
function helpExit(usage4) {
  process.stdout.write(usage4.endsWith("\n") ? usage4 : usage4 + "\n");
  process.exit(0);
}
function flagValue(argv, name) {
  const idx = argv.indexOf(name);
  return idx === -1 ? void 0 : argv[idx + 1];
}
function normalizeRel(p) {
  const parts = String(p).replace(/\\/g, "/").split("/");
  const out = [];
  for (const seg of parts) {
    if (seg === "" || seg === ".") continue;
    if (seg === "..") {
      out.pop();
      continue;
    }
    out.push(seg);
  }
  return out.join("/");
}
var GLOB_DIALECTS = {
  /** Repo-relative PATH patterns with a real globstar (design-evolution module patterns). */
  path: { starCrossesSlash: false, globstar: "cross", questionMark: "non-slash" },
  /** Ref/branch NAMES: `*` and `?` may both cross `/`; no globstar distinction. */
  branch: { starCrossesSlash: true, globstar: "none", questionMark: "any" },
  /** rsync's own grammar (plugin/shipped-set-rules.txt): neither `*` nor `?` crosses `/`. */
  rsync: { starCrossesSlash: false, globstar: "none", questionMark: "non-slash" },
  /** Milestone `## Touches` globs: `**` crosses AND eats one following `/`; `?` is a LITERAL char. */
  touches: { starCrossesSlash: false, globstar: "cross-and-slash", questionMark: "literal" }
};
var GLOB_LITERAL_METACHARS = "\\^$.|+()[]{}";
function compileGlobPattern(glob, dialect) {
  const g = String(glob);
  let out = "^";
  for (let i = 0; i < g.length; i++) {
    const ch = g[i];
    if (ch === "*") {
      if (dialect.globstar !== "none" && g[i + 1] === "*") {
        i++;
        if (dialect.globstar === "cross-and-slash" && g[i + 1] === "/") i++;
        out += ".*";
      } else {
        out += dialect.starCrossesSlash ? ".*" : "[^/]*";
      }
    } else if (ch === "?") {
      out += dialect.questionMark === "any" ? "." : dialect.questionMark === "literal" ? "\\?" : "[^/]";
    } else if (GLOB_LITERAL_METACHARS.includes(ch)) {
      out += `\\${ch}`;
    } else {
      out += ch;
    }
  }
  return new RegExp(`${out}$`);
}
function isDirectEntry(importMeta, argv1, expectedBase) {
  void importMeta;
  const entry = argv1 || process.argv[1];
  if (!entry) return false;
  return path.basename(entry).replace(/\.(?:js|ts|mjs)$/, "") === expectedBase;
}
function isDirectEntrySafe(expectedBase) {
  try {
    return isDirectEntry(void 0, void 0, expectedBase);
  } catch {
    return false;
  }
}
function createSelftest(opts) {
  const { flavor, label, verb = "selftest", collectFailures = false, dumpFailuresJson = false } = opts;
  let pass = 0;
  let fail2 = 0;
  let allPassed = true;
  const failures = [];
  const check = (name, condition, detail) => {
    if (condition) {
      pass++;
      if (flavor !== "counters") console.log(`SELFTEST PASS: ${name} \u2014 ${detail}`);
      return;
    }
    fail2++;
    allPassed = false;
    if (flavor === "counters") {
      console.error(`FAIL: ${name}${detail ? ` \u2014 ${detail}` : ""}`);
      return;
    }
    console.error(`SELFTEST FAIL: ${name} \u2014 ${detail}`);
    if (collectFailures) failures.push({ name, detail });
  };
  const report = () => {
    if (flavor === "counters") {
      console.log(`
${label} --${verb}: ${pass} passed, ${fail2} failed`);
      return fail2 === 0;
    }
    if (flavor === "cases-period") {
      if (allPassed) {
        console.log("SELFTEST: all fixture cases PASS.");
        return true;
      }
      console.error("SELFTEST: one or more fixture cases FAILED.");
      return false;
    }
    console.log(`
SELFTEST: ${allPassed ? "all fixture cases PASS" : "SOME FIXTURES FAILED"}`);
    if (dumpFailuresJson && !allPassed) console.log(JSON.stringify({ ok: false, failures }));
    return allPassed;
  };
  return {
    check,
    get pass() {
      return pass;
    },
    get fail() {
      return fail2;
    },
    get allPassed() {
      return allPassed;
    },
    get failures() {
      return failures;
    },
    report
  };
}

// .tmp-dist-publish-worktrees/publish-5xBrmt/scripts/duration-report.ts
import fs12 from "node:fs";
import path12 from "node:path";

// packages/quay/src/kernel/regex-escape.ts
function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// packages/quay/src/kernel/frontmatter.ts
var import_yaml = __toESM(require_dist());
function parseFrontmatterCompletely(frontmatterRaw) {
  return (0, import_yaml.parse)(frontmatterRaw) ?? {};
}

// .tmp-dist-publish-worktrees/publish-5xBrmt/scripts/wiring-coverage-check.ts
import { readFileSync } from "node:fs";
var WIRING_VERB_RE = /\b(invokes?|calls?|dispatches?|enforces?|wires?|routes?|delegates?)\b|(?<!(?:'s|s'|its|their|my|our|your|his|her|whose)\s)\bowns?\b/i;
var EVIDENCE_RE = /\b(real|production|callsite|call site|reachability|reachable|evidence|wired|confirm(?:ed|s|ation)?|reproduc\w*|verifi(?:ed|es|cation)?|proven?|proves?)\b/i;
function splitListAwareBlocks(paragraph) {
  const lines = paragraph.split(/\n/);
  const bulletStart = /^\s*(?:[-*]\s+|\d+\.\s+|\|.*\|\s*$)/;
  const blocks = [];
  let current = [];
  for (const line of lines) {
    if (bulletStart.test(line) && current.length > 0) {
      blocks.push(current.join("\n"));
      current = [line];
    } else {
      current.push(line);
    }
  }
  if (current.length > 0) blocks.push(current.join("\n"));
  return blocks;
}
function splitSentences(text) {
  return text.split(/\n{2,}/).flatMap((para) => splitListAwareBlocks(para)).flatMap((block) => block.split(/(?<=[.!?]|\*\*)\s+(?=[A-Z`"]|\*\*)/)).map((s) => s.replace(/\s+/g, " ").trim()).filter(Boolean);
}
function backtickIdentifiers(sentence) {
  const idents = /* @__PURE__ */ new Set();
  const re = /`([^`]+)`/g;
  let m;
  while (m = re.exec(sentence)) {
    const id = m[1].trim();
    if (id) idents.add(id);
  }
  return [...idents];
}
var STAGE_BOUNDARY_TOKENS = /* @__PURE__ */ new Set([
  // execute-milestone.js phase boundaries (workflow-event-schema.mjs VALID_STAGES)
  "Verify",
  "Prepared",
  "Build",
  "Build-Evidence",
  "Audit",
  "Gate",
  "Reconcile",
  "Land",
  // prepare-milestone.js phase boundaries
  "Admission",
  "Preflight",
  "ProposalAuthors",
  "Adjudicate",
  "ProposalReview",
  "PlanAuthor",
  "PlanCheck",
  "Receipt"
]);
var STAGE_BOUNDARY_WORD_RE = /(?:^|[^A-Za-z])(?:verify|prepared|build|audit|gate|reconcile|land|admission|preflight|proposalauthors|adjudicate|proposalreview|planauthor|plancheck|receipt|stage)(?:[^A-Za-z]|$)/i;
var ENUM_LABEL_RE = /[-_.]?(?:e|ac|c|m|b|a|w|find|finding|claim|clause)\s*[-_.]?\d+\b/gi;
var MIRROR_NAME_RE = /\b(?:execute-milestone|prepare-milestone)(?:\.js)?\b/gi;
function _stageStripped(id) {
  let x = id.replace(STAGE_BOUNDARY_WORD_RE, "").replace(ENUM_LABEL_RE, "").replace(MIRROR_NAME_RE, "workflow");
  x = x.replace(/([a-z])(stage)([A-Z])/gi, "$1$3");
  x = x.replace(/(?:^|[^a-z])emit[-_ ]?event[a-z0-9-]*/i, "emitevent");
  return x;
}
function _normalizedIdents(identifiers) {
  return [
    ...new Set(
      identifiers.filter((id) => !STAGE_BOUNDARY_TOKENS.has(id)).map((id) => _stageStripped(id.trim())).filter(Boolean)
    )
  ];
}
function _patternKey(identifiers) {
  return _normalizedIdents(identifiers).sort().join("\0");
}
function extractMechanismClaims(sectionText) {
  if (!sectionText) return [];
  const claims = [];
  for (const sentence of splitSentences(sectionText)) {
    if (!WIRING_VERB_RE.test(sentence)) continue;
    const identifiers = backtickIdentifiers(sentence);
    if (identifiers.length >= 2) {
      claims.push({ sentence, identifiers });
    }
  }
  const byKey = /* @__PURE__ */ new Map();
  for (const c of claims) {
    const key = _patternKey(c.identifiers);
    if (key === "") continue;
    if (!byKey.has(key)) byKey.set(key, { ...c, sentence: c.sentence });
    else {
      const existing = byKey.get(key);
      existing.sentence += " " + c.sentence;
    }
  }
  return [...byKey.values()];
}
var MECHANISM_HEADING_RE = /^(?:chosen mechanism|key design decisions|mechanism-claim(?:\s+wiring\s+coverage|\s*(?:→|->|=>|to)\s*(?:ac|acceptance)\s*coverage))\b/i;
var WIRING_CLAIM_MARKER_RE = /^\*\*\s*\[?\s*WIRING[- ]CLAIM\b/i;
function isMechanismSubsectionHeading(headingText) {
  return MECHANISM_HEADING_RE.test((headingText || "").trim());
}
function extractMechanismSubsections(proposalText) {
  if (!proposalText) return "";
  const lines = proposalText.split(/\r?\n/);
  const out = [];
  let inMechanism = false;
  let i = 0;
  while (i < lines.length) {
    const rawLine = lines[i];
    const line = rawLine.trim();
    const h3 = line.match(/^#{3}\s+(.+)$/);
    if (h3) {
      inMechanism = isMechanismSubsectionHeading(h3[1]);
      if (inMechanism) out.push(rawLine);
      i++;
      continue;
    }
    const boldHead = line.match(/^\*\*\s*(.+?)\s*[:.]\s*\*\*/);
    if (boldHead && isMechanismSubsectionHeading(boldHead[1])) {
      inMechanism = true;
      out.push(rawLine);
      i++;
      continue;
    }
    if (WIRING_CLAIM_MARKER_RE.test(line)) {
      out.push(rawLine);
      i++;
      while (i < lines.length) {
        const cont = lines[i];
        const ct = cont.trim();
        if (ct === "" || /^#{3}\s+/.test(ct)) break;
        out.push(cont);
        i++;
      }
      continue;
    }
    if (inMechanism) out.push(rawLine);
    i++;
  }
  return out.join("\n");
}
function sourceForWiringCoverage(sourceSectionText) {
  if (!sourceSectionText) return "";
  const narrowed = extractMechanismSubsections(sourceSectionText);
  return narrowed.trim() !== "" ? narrowed : sourceSectionText;
}
function bulletsOf(sectionText) {
  if (!sectionText) return [];
  const lines = sectionText.split(/\r?\n/);
  const bullets = [];
  let current = null;
  for (const line of lines) {
    if (/^\s*[-*]\s+\[[ xX]\]\s+\S/.test(line)) {
      if (current !== null) bullets.push(current);
      current = line.trim();
    } else if (current !== null && /^\s+\S/.test(line)) {
      current += " " + line.trim();
    } else if (current !== null && line.trim() === "") {
    } else if (current !== null && /^\S/.test(line)) {
      bullets.push(current);
      current = null;
    }
  }
  if (current !== null) bullets.push(current);
  return bullets;
}
function checkWiringCoverage(sourceSectionText, acSectionText) {
  if (!sourceSectionText || !sourceSectionText.trim()) {
    return {
      ok: false,
      code: "wiring-coverage-empty-source",
      message: "source section is empty/absent \u2014 nothing to wire-check (fail-closed: an empty source section is indistinguishable from 'never looked'; pass --allow-empty to waive)",
      claims: [],
      uncovered: []
    };
  }
  const claims = extractMechanismClaims(sourceForWiringCoverage(sourceSectionText));
  if (claims.length === 0) {
    return {
      ok: true,
      code: "wiring-coverage-none-claimed",
      message: "no mechanism claims (wiring-verb sentence naming >=2 backtick identifiers) found in the source section",
      claims: [],
      uncovered: []
    };
  }
  const bullets = bulletsOf(acSectionText);
  const uncovered = claims.filter(
    (claim) => !bullets.some((b) => claim.identifiers.every((id) => b.includes(id)) && EVIDENCE_RE.test(b))
  );
  if (uncovered.length > 0) {
    return {
      ok: false,
      code: "wiring-coverage-uncovered",
      message: `${uncovered.length} of ${claims.length} mechanism claim(s) have no matching, evidence-requiring '## Acceptance Criteria' item: ${uncovered.map((c) => `"${c.sentence.slice(0, 100)}${c.sentence.length > 100 ? "\u2026" : ""}"`).join("; ")}`,
      claims,
      uncovered
    };
  }
  return {
    ok: true,
    code: "wiring-coverage-complete",
    message: `all ${claims.length} mechanism claim(s) have a matching, evidence-requiring AC item`,
    claims,
    uncovered: []
  };
}
function extractSectionForCli(body, heading) {
  const lines = body.split(/\r?\n/);
  const escaped = escapeRegExp(heading);
  const headRe = new RegExp(`^##\\s+${escaped}\\s*$`);
  const out = [];
  let inSection = false;
  for (const line of lines) {
    if (headRe.test(line)) {
      inSection = true;
      continue;
    }
    if (inSection && /^##\s+/.test(line)) break;
    if (inSection) out.push(line);
  }
  return out.join("\n").trim();
}
function wiringFindingsFromUncovered(uncovered) {
  return (uncovered || []).map((claim, i) => ({
    subsystem: "wiring-coverage",
    summary: `Mechanism claim has no matching, evidence-requiring AC item: "${claim.sentence.slice(0, 120)}${claim.sentence.length > 120 ? "\u2026" : ""}"`,
    severity: "blocker",
    blocking: true,
    evidence: `checkWiringCoverage() returned uncovered claim #${i + 1}; identifiers: ${claim.identifiers.map((id) => "`" + id + "`").join(", ")}`,
    claimRef: claim.identifiers.join("+"),
    disposition: "unresolved",
    rootCauseKey: "wiring-coverage-format",
    repairable: true
  }));
}
var _runAsCli = isDirectEntrySafe("wiring-coverage-check");
if (_runAsCli) {
  const argv = process.argv.slice(2);
  if (argv.includes("--help") || argv.includes("-h")) helpExit("usage: wiring-coverage-check.ts --task <path/to/task.md> [--allow-empty]");
  const allowEmpty = argv.includes("--allow-empty");
  const taskIdx = argv.indexOf("--task");
  const taskPath = taskIdx >= 0 ? argv[taskIdx + 1] : void 0;
  if (!taskPath) {
    console.error("usage: wiring-coverage-check.ts --task <path/to/task.md> [--allow-empty]");
    process.exit(2);
  }
  let body;
  try {
    body = readFileSync(taskPath, "utf8");
  } catch (e) {
    console.error(`wiring-coverage-check: cannot read task file ${taskPath}: ${e.message}`);
    process.exit(2);
  }
  const proposalText = extractSectionForCli(body, "Proposal");
  const acText = extractSectionForCli(body, "Acceptance Criteria");
  let verdict = checkWiringCoverage(proposalText, acText);
  if (verdict.code === "wiring-coverage-empty-source") {
    if (!allowEmpty) {
      console.error(`wiring-coverage-check: ${verdict.message}`);
      process.exit(1);
    }
    verdict = {
      ...verdict,
      ok: true,
      code: "wiring-coverage-empty-source-allow-empty",
      message: "source section is empty/absent but --allow-empty was passed \u2014 the empty-source guard is waived (verification did NOT run; the 'empty' report is explicit)"
    };
  }
  const findings = wiringFindingsFromUncovered(verdict.uncovered);
  console.log(
    JSON.stringify(
      { ok: verdict.ok, code: verdict.code, message: verdict.message, claims: verdict.claims, findings },
      null,
      2
    )
  );
  process.exit(0);
}

// .tmp-dist-publish-worktrees/publish-5xBrmt/scripts/touches-orthogonality-check.ts
import fs5 from "node:fs";

// .tmp-dist-publish-worktrees/publish-5xBrmt/scripts/repo-root.ts
import fs from "node:fs";
import path2 from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
var MAX_DEPTH = 16;
function isProviderRootShape(dir) {
  if (fs.existsSync(path2.join(dir, ".quay", "config.yml"))) return true;
  return fs.existsSync(path2.join(dir, "package.json")) && fs.existsSync(path2.join(dir, "plugin")) && fs.existsSync(path2.join(dir, "scripts", "test.sh"));
}
function repoRoot(startDir = path2.dirname(fileURLToPath(import.meta.url)), opts = {}) {
  let dir = path2.resolve(startDir);
  for (let i = 0; i < MAX_DEPTH; i++) {
    if (opts.strict) {
      if (isProviderRootShape(dir)) return dir;
    } else {
      const hasPkg = fs.existsSync(path2.join(dir, "package.json"));
      if (hasPkg && fs.existsSync(path2.join(dir, "plugin")) && fs.existsSync(path2.join(dir, "scripts", "test.sh"))) {
        return dir;
      }
      if (hasPkg && fs.existsSync(path2.join(dir, ".quay", "config.yml"))) {
        return dir;
      }
      if (fs.existsSync(path2.join(dir, ".git"))) {
        return dir;
      }
    }
    const parent = path2.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  if (opts.strict) return "";
  try {
    return execFileSync("git", ["rev-parse", "--show-toplevel"], {
      encoding: "utf8",
      timeout: 5e3,
      stdio: ["ignore", "pipe", "ignore"]
    }).trim();
  } catch {
    return process.cwd();
  }
}

// .tmp-dist-publish-worktrees/publish-5xBrmt/scripts/touches-orthogonality-check.ts
import path6 from "node:path";
import { fileURLToPath as fileURLToPath3 } from "node:url";

// .tmp-dist-publish-worktrees/publish-5xBrmt/scripts/core-src-import.ts
import fs2 from "node:fs";
import path3 from "node:path";
import { fileURLToPath as fileURLToPath2, pathToFileURL } from "node:url";
var HERE = path3.dirname(fileURLToPath2(import.meta.url));
var MAX_DEPTH2 = 8;
function resolveCoreSrcFile(rel, startDir = HERE) {
  let dir = path3.resolve(startDir);
  for (let i = 0; i < MAX_DEPTH2; i++) {
    const repoTree = path3.join(dir, "packages", "quay", "src", rel);
    if (fs2.existsSync(repoTree)) return repoTree;
    const staged = path3.join(dir, "src", rel);
    if (fs2.existsSync(staged)) return staged;
    const parent = path3.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return null;
}
async function acquireCoreSrc(primary, rel) {
  try {
    return await primary();
  } catch (err) {
    if (err?.code !== "ERR_MODULE_NOT_FOUND") throw err;
    const fallback = resolveCoreSrcFile(rel);
    if (!fallback) throw err;
    try {
      return await import(pathToFileURL(fallback).href);
    } catch {
      throw err;
    }
  }
}

// .tmp-dist-publish-worktrees/publish-5xBrmt/scripts/fs-walk.ts
import fs3 from "node:fs";
import path4 from "node:path";
function visibleDirPrefixes(paths) {
  const dirs = /* @__PURE__ */ new Set();
  for (const p of paths) {
    let i = p.lastIndexOf("/");
    while (i > 0) {
      const d = p.slice(0, i);
      if (dirs.has(d)) break;
      dirs.add(d);
      i = d.lastIndexOf("/");
    }
  }
  return dirs;
}
function walkFiles(root, opts = {}) {
  const prune = opts.prune;
  const include = opts.include;
  const entryKind = opts.entryKind ?? "dirent";
  const maxDepth = opts.maxDepth ?? Number.POSITIVE_INFINITY;
  const absolute = opts.absolute ?? false;
  const wantSort = opts.sort ?? true;
  const visible = opts.visible ?? null;
  const visibleDirs = visible ? visibleDirPrefixes(visible.paths) : null;
  const out = [];
  if (!fs3.existsSync(root)) return out;
  const isVisible = (abs, isDir) => {
    if (!visible || !visibleDirs) return true;
    const rel = path4.relative(visible.root, abs).split(path4.sep).join("/");
    return isDir ? visibleDirs.has(rel) : visible.paths.has(rel);
  };
  const record = (abs) => {
    out.push(absolute ? abs : path4.relative(root, abs).split(path4.sep).join("/"));
  };
  const walk = (dir, depth) => {
    let entries;
    try {
      entries = fs3.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      let isDir;
      if (entryKind === "dirent") {
        isDir = e.isDirectory();
      } else {
        try {
          isDir = fs3.statSync(path4.join(dir, e.name)).isDirectory();
        } catch {
          continue;
        }
      }
      if (prune && prune(e.name, isDir)) continue;
      const abs = path4.join(dir, e.name);
      if (!isVisible(abs, isDir)) continue;
      if (isDir) {
        if (depth < maxDepth) walk(abs, depth + 1);
        continue;
      }
      const ext = path4.extname(e.name);
      if (!include || include(e.name, ext, entryKind === "dirent" ? e : null)) record(abs);
    }
  };
  walk(root, 1);
  return wantSort ? out.sort() : out;
}

// packages/quay/src/domain/touches-annotation.ts
function stripTrailingFullWidthAnnotation(s) {
  const t = s.trimEnd();
  const i = t.length - 1;
  if (t[i] !== "\uFF09") return s;
  let depth = 0;
  let open = -1;
  for (let j = i; j >= 0; j--) {
    const c = t[j];
    if (c === "\uFF09") depth++;
    else if (c === "\uFF08" && --depth === 0) {
      open = j;
      break;
    }
  }
  if (open === -1) return s;
  let k = open;
  while (k > 0 && /\s/.test(t[k - 1])) k--;
  return t.slice(0, k);
}
var TOUCH_PATH_TOKEN_RE = /^[^\s`'"()（）]+/;
var TOUCH_CONCRETE_PATH_RE = /\/|\.[A-Za-z0-9]{1,10}$/;
var TOUCH_ANNOTATION_HEAD_RE = /^[`'"（(]/;
function stripTouchAnnotation(entry) {
  const raw = String(entry);
  const t = raw.trim();
  const m = TOUCH_PATH_TOKEN_RE.exec(t);
  if (m && TOUCH_CONCRETE_PATH_RE.test(m[0])) {
    const tail = t.slice(m[0].length).replace(/^\s+/, "");
    if (tail && TOUCH_ANNOTATION_HEAD_RE.test(tail)) return m[0];
  }
  let s = raw.trimEnd();
  for (; ; ) {
    const before = s;
    s = stripTrailingFullWidthAnnotation(s);
    s = s.replace(/\s*\([^)]*\)\s*$/, "").trimEnd();
    if (s === before) break;
  }
  return s.trim();
}
var TOUCH_QUOTE_STRIP_RE = /^[`"']+|[`"']+$/g;
function stripTouchQuotes(entry) {
  return String(entry).replace(TOUCH_QUOTE_STRIP_RE, "").trim();
}
function normalizeTouchEntry(entry) {
  const stripped = stripTouchAnnotation(stripTouchQuotes(entry));
  const cleaned = stripTouchQuotes(stripped);
  return cleaned.replace(/^\.\//, "").trim();
}
function parseTouchBulletPaths(touchesSection) {
  if (!touchesSection) return [];
  return String(touchesSection).split(/\r?\n/).map((l) => l.trim()).filter((l) => /^[-*]\s+/.test(l)).map((l) => l.replace(/^[-*]\s+/, "").trim()).map(normalizeTouchEntry).filter(Boolean);
}

// packages/quay/src/domain/task-self-touch.ts
var NON_DISPATCHABLE_LABELS = ["fixture", "ac"];
function tagFromAnnotation(text) {
  const a = String(text ?? "").trim().toLowerCase();
  if (a === "new") return "new";
  if (a === "delete" || a === "deleted") return "delete";
  return null;
}
function touchTagOf(entry) {
  const e = stripTouchQuotes(String(entry ?? ""));
  const tag = tagFromAnnotation(e.match(/\s*\(([^)]*)\)\s*$/)?.[1]);
  if (tag) return tag;
  return tagFromAnnotation(e.match(/\s*\(([^)]*)\)\s*[（]/)?.[1]);
}
function parseTouchEntriesWithTags(touchesSection) {
  if (!touchesSection) return [];
  const out = [];
  for (const raw of String(touchesSection).split(/\r?\n/)) {
    const line = raw.trim();
    const m = line.match(/^[-*]\s+(.+)$/);
    if (!m) continue;
    let entry = m[1].trim();
    entry = stripTouchQuotes(entry);
    const tag = touchTagOf(entry);
    const path17 = normalizeTouchEntry(entry);
    if (!path17) continue;
    out.push({ path: path17, tag });
  }
  return out;
}
function extractTouchesSection(fullText) {
  const lines = String(fullText).split(/\r?\n/);
  const candidates = [];
  for (let i = 0; i < lines.length; i++) {
    const heading = lines[i].trimEnd().match(/^(#{1,6})\s+(.*)$/);
    if (!heading) continue;
    const text = heading[2].trim();
    if (/^touches\b/i.test(text)) candidates.push({ line: i, level: heading[1].length, text });
  }
  if (candidates.length === 0) {
    return { hasSection: false, section: "", heading: null, startLine: null, level: null };
  }
  const exact = candidates.filter((c) => c.text.toLowerCase() === "touches");
  const chosen = exact.length ? exact[0] : candidates.slice().sort((a, b) => a.level - b.level || a.line - b.line)[0];
  const out = [];
  for (let i = chosen.line + 1; i < lines.length; i++) {
    const line = lines[i].trimEnd();
    if (/^#{1,6}\s+/.test(line)) break;
    out.push(line);
  }
  return {
    hasSection: true,
    section: out.join("\n"),
    heading: chosen.text,
    startLine: chosen.line + 1,
    level: chosen.level
  };
}
function frontmatterRole(taskBody) {
  const m = String(taskBody || "").match(/^role:\s*["']?([^\s"']+)/m);
  return m ? m[1] : null;
}
function selfTouchEntry(taskBody, taskId) {
  const { hasSection, section } = extractTouchesSection(taskBody);
  if (!hasSection) return null;
  const expected = `tasks/${taskId}.md`;
  return parseTouchEntriesWithTags(section).find((e) => e.path === expected) ?? null;
}
function selfTouchCheck(taskBody, taskId, role) {
  const expected = `tasks/${taskId}.md`;
  const entry = selfTouchEntry(taskBody, taskId);
  const ok = entry !== null && entry.tag !== "new";
  const compound = (role ?? frontmatterRole(taskBody)) === "compound";
  return { ok, expected, entry, compound };
}
function isFixtureTask(raw) {
  const fm = String(raw).match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!fm) return false;
  const flow = fm[1].match(/^labels:\s*\[([^\]]*)\]\s*$/m);
  if (flow) {
    return flow[1].split(",").some((v) => NON_DISPATCHABLE_LABELS.includes(v.trim().replace(/^["']|["']$/g, "")));
  }
  const lines = fm[1].split(/\r?\n/);
  const idx = lines.findIndex((l) => /^labels:\s*$/.test(l));
  if (idx < 0) return false;
  for (let i = idx + 1; i < lines.length; i++) {
    const m = lines[i].match(/^\s+-\s+(.+?)\s*$/);
    if (m) {
      if (NON_DISPATCHABLE_LABELS.includes(m[1].replace(/^["']|["']$/g, ""))) return true;
    } else if (/^\S/.test(lines[i])) break;
  }
  return false;
}

// .tmp-dist-publish-worktrees/publish-5xBrmt/scripts/touches-parser.ts
if (isDirectEntry(import.meta, void 0, "touches-parser")) {
  process.stdout.write("Usage: touches-parser.ts is a shared module, not a CLI \u2014 import { parseTouchEntries, extractTouchesSection, stripTouchAnnotation, diagnoseTouches } from it.\n");
}

// .tmp-dist-publish-worktrees/publish-5xBrmt/scripts/touches-orthogonality-check.ts
var { isRuntimeArtifactPath: isRuntimeArtifactPath2, loadRuntimeArtifactPatterns: loadRuntimeArtifactPatterns2 } = await acquireCoreSrc(
  () => Promise.resolve().then(() => (init_runtime_artifacts(), runtime_artifacts_exports)),
  "runtime-artifacts.ts"
);
var OVERBROAD = /* @__PURE__ */ new Set(["**", "*", "**/*", "./**", "**/**"]);
var normalizePath = normalizeRel;
function isOverbroadDeclaration(glob) {
  const g = normalizePath(glob);
  if (g === "" || OVERBROAD.has(g)) return true;
  let concrete = 0;
  for (const seg of g.split("/")) {
    if (/[*?]/.test(seg)) return concrete < 2;
    concrete++;
  }
  return false;
}
function parseTouches(text) {
  const { hasSection, section } = extractTouchesSection(text);
  const globs = parseTouchBulletPaths(section).map((g) => {
    if (g && g.endsWith("/") && !/[*?]/.test(g)) g += "**";
    return g;
  });
  return { hasSection, globs };
}
var MATCH_RE_CACHE = /* @__PURE__ */ new Map();
function matchGlob(glob, filePath) {
  let re = MATCH_RE_CACHE.get(glob);
  if (re === void 0) {
    re = globToRegExp(glob);
    MATCH_RE_CACHE.set(glob, re);
  }
  return re.test(filePath);
}
function globToRegExp(glob) {
  return compileGlobPattern(String(glob), GLOB_DIALECTS.touches);
}
var SKIP_DIRS = /* @__PURE__ */ new Set([".git", "node_modules", ".quay"]);
function walkFiles2(root) {
  const rels = walkFiles(root, {
    sort: false,
    prune: (name, isDir) => isDir && SKIP_DIRS.has(name),
    include: (_name, _ext, entry) => entry.isFile() || entry.isSymbolicLink()
  });
  return rels.filter((rel) => {
    try {
      return fs5.statSync(path6.join(root, rel)).isFile();
    } catch {
      return false;
    }
  });
}
function expandGlobs(globs, root, files = null) {
  const all = files ?? walkFiles2(root);
  const set = /* @__PURE__ */ new Set();
  for (const g of globs) {
    for (const f of all) if (matchGlob(g, f)) set.add(f);
  }
  return set;
}
function filesDisjoint(setA, setB) {
  const overlaps = [];
  for (const f of setA) if (setB.has(f)) overlaps.push(f);
  overlaps.sort();
  return { disjoint: overlaps.length === 0, overlaps };
}
function checkTouchesPair(parsedA, parsedB, expand) {
  for (const [p, who] of [[parsedA, "A"], [parsedB, "B"]]) {
    if (!p.hasSection || p.globs.length === 0) {
      return { disjoint: false, overlaps: [], reason: `conservative: side ${who} declares no/empty ## Touches \u2192 serialize` };
    }
    const bad = p.globs.find((g) => isOverbroadDeclaration(g));
    if (bad) {
      return { disjoint: false, overlaps: [], reason: `conservative: side ${who} has overbroad glob "${bad}" \u2192 serialize` };
    }
  }
  const setA = expand(parsedA.globs);
  const setB = expand(parsedB.globs);
  if (setA.size === 0 || setB.size === 0) {
    const who = setA.size === 0 ? "A" : "B";
    return { disjoint: false, overlaps: [], reason: `conservative: side ${who} globs matched nothing (empty expansion \u2014 likely a typo) \u2192 serialize` };
  }
  const { disjoint, overlaps } = filesDisjoint(setA, setB);
  return { disjoint, overlaps, reason: disjoint ? "disjoint file-sets" : "overlapping file-sets" };
}
function checkOuterInflight(parsed, outerInflightFiles, expand) {
  if (!outerInflightFiles || outerInflightFiles.length === 0) {
    return { blocked: [], ok: true };
  }
  const taskSet = expand(parsed.globs);
  const blocked = [];
  for (const f of outerInflightFiles) {
    const hasWildcard = /[*?]/.test(f);
    if (hasWildcard || f.endsWith("/")) {
      const glob = f.endsWith("/") && !hasWildcard ? `${f}**` : f;
      for (const m of expand([glob])) if (taskSet.has(m)) blocked.push(m);
    } else {
      const p = normalizePath(f);
      if (taskSet.has(p)) blocked.push(p);
    }
  }
  blocked.sort();
  return { blocked, ok: blocked.length === 0 };
}
function checkDispatchEligibility(parsedA, parsedB, outerInflightFiles, expand) {
  const pair = checkTouchesPair(parsedA, parsedB, expand);
  if (!pair.disjoint) return pair;
  for (const [parsed, who] of [[parsedA, "A"], [parsedB, "B"]]) {
    const oc = checkOuterInflight(parsed, outerInflightFiles, expand);
    if (!oc.ok) {
      return { disjoint: false, overlaps: oc.blocked, reason: `outer-inflight occupancy: side ${who} touches ${oc.blocked.join(", ")} \u2192 serialize (outer owns it in flight)` };
    }
  }
  return pair;
}
function checkBenignRuntimeDirty(taskBody, dirtyPaths, rtPatterns = []) {
  if (!dirtyPaths || dirtyPaths.length === 0) {
    return { benign: false, reason: "no dirty paths to classify", violations: [] };
  }
  const { hasSection, globs } = parseTouches(taskBody);
  if (!hasSection || globs.length === 0) {
    return { benign: false, reason: "conservative: task declares no/empty ## Touches \u2192 cannot prove the dirty path is outside its write surface", violations: [] };
  }
  const overbroad = globs.find((g) => isOverbroadDeclaration(g));
  if (overbroad) {
    return { benign: false, reason: `conservative: overbroad glob "${overbroad}" \u2192 cannot prove disjoint`, violations: [] };
  }
  const patterns = Array.isArray(rtPatterns) ? rtPatterns : [];
  const violations = [];
  for (const raw of dirtyPaths) {
    const p = normalizePath(raw);
    const underDotQuay = p === ".quay" || p.startsWith(".quay/");
    const isQuayRuntimeArtifact = !underDotQuay && patterns.length > 0 && isRuntimeArtifactPath2(p, patterns);
    if (!underDotQuay && !isQuayRuntimeArtifact) {
      violations.push({ path: raw, why: patterns.length === 0 ? "not under .quay/" : "not under .quay/ and matches no pattern of the runtime-artifact manifest" });
      continue;
    }
    const hit = globs.find((g) => matchGlob(g, p));
    if (hit) violations.push({ path: raw, why: `matches task ## Touches glob "${hit}"` });
  }
  if (violations.length > 0) {
    return { benign: false, reason: "dirty paths are not all untracked quay runtime files (`.quay/` or a runtime-artifact-manifest pattern) outside the task's ## Touches", violations };
  }
  return { benign: true, reason: "all dirty paths are untracked quay runtime files (`.quay/` or a runtime-artifact-manifest pattern) outside the task's ## Touches", violations: [] };
}
function touchExists(p, root) {
  const hasWildcard = /[*?]/.test(p);
  const glob = p.endsWith("/") && !hasWildcard ? `${p}**` : p;
  if (hasWildcard || glob !== p) {
    return expandGlobs([glob], root).size > 0;
  }
  return fs5.existsSync(path6.join(root, glob));
}
function checkTouchesResolve(entries, root) {
  const results = [];
  let mustExist = 0;
  let missing = 0;
  for (const e of entries) {
    if (e.tag === "new" || e.tag === "delete") {
      results.push({ path: e.path, tag: e.tag, exists: null });
      continue;
    }
    mustExist++;
    const ok = touchExists(e.path, root);
    results.push({ path: e.path, tag: e.tag, exists: ok });
    if (!ok) missing++;
  }
  const majorityMissing = mustExist > 0 && missing > mustExist / 2;
  return { results, mustExist, missing, majorityMissing };
}
function checkTaskTouchesResolve(taskBody, root) {
  const { hasSection, section } = extractTouchesSection(taskBody);
  const entries = hasSection ? parseTouchEntriesWithTags(section) : [];
  return { hasSection, ...checkTouchesResolve(entries, root) };
}
function scanReadyTasksSelfTouch(tasksDir) {
  const out = [];
  if (!fs5.existsSync(tasksDir)) return out;
  for (const f of fs5.readdirSync(tasksDir).filter((f2) => f2.endsWith(".md"))) {
    const id = f.replace(/\.md$/, "");
    const raw = fs5.readFileSync(path6.join(tasksDir, f), "utf8");
    if (!/^status:\s*["']?ready["']?\s*$/m.test(raw)) continue;
    if (isFixtureTask(raw)) continue;
    const { ok, expected, entry, compound } = selfTouchCheck(raw, id);
    out.push({ id, ok, expected, entry, compound });
  }
  out.sort((a, b) => a.id.localeCompare(b.id));
  return out;
}
function usage() {
  process.stderr.write("Usage: touches-orthogonality-check.mjs [--root <dir>] <charterA.md> <charterB.md>\n");
  process.stderr.write("       touches-orthogonality-check.mjs --check-pair [--root <dir>] <charterA.md> <charterB.md> [--outer-inflight <path> ...]\n");
  process.stderr.write("       touches-orthogonality-check.mjs --resolve [--root <dir>] <task.md>\n");
  process.stderr.write("       touches-orthogonality-check.mjs --self-touch [--root <dir>] <task.md>\n");
  process.stderr.write("       touches-orthogonality-check.mjs --self-touch-scan [--root <dir>]\n");
  process.stderr.write("       touches-orthogonality-check.mjs --runtime-dirty --task <id> [--root <dir>] <path>\u2026\n");
}
function mainResolve(args) {
  let root = null;
  const files = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--resolve") continue;
    if (args[i] === "--root") {
      root = args[++i];
      continue;
    }
    files.push(args[i]);
  }
  if (files.length !== 1) {
    usage();
    return 2;
  }
  const file = files[0];
  if (!fs5.existsSync(file)) {
    process.stderr.write(`ERROR: task not found: ${file}
`);
    return 2;
  }
  const rootDir = root ? path6.resolve(root) : repoRoot(path6.resolve(path6.dirname(file)));
  const r = checkTaskTouchesResolve(fs5.readFileSync(file, "utf8"), rootDir);
  if (!r.hasSection) {
    process.stdout.write(`RESOLVE ${file}: no ## Touches section \u2014 no existence claims to verify
`);
    return 0;
  }
  for (const res of r.results) {
    if (res.exists === null) process.stdout.write(`  skip (${res.tag}): ${res.path}
`);
    else if (res.exists) process.stdout.write(`  ok:          ${res.path}
`);
    else process.stdout.write(`  MISSING:     ${res.path}
`);
  }
  process.stdout.write(
    `RESOLVE ${file}: ${r.missing}/${r.mustExist} non-tagged touches missing \u2014 ` + (r.majorityMissing ? "MAJORITY-MISSING (NOT dispatchable)" : "resolves (dispatchable)") + "\n"
  );
  return r.majorityMissing ? 1 : 0;
}
function mainSelfTouch(args) {
  let root = null;
  const files = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--self-touch") continue;
    if (args[i] === "--root") {
      root = args[++i];
      continue;
    }
    files.push(args[i]);
  }
  if (files.length !== 1) {
    usage();
    return 2;
  }
  const file = files[0];
  if (!fs5.existsSync(file)) {
    process.stderr.write(`ERROR: task not found: ${file}
`);
    return 2;
  }
  const body = fs5.readFileSync(file, "utf8");
  const id = path6.basename(file, ".md");
  const { ok, expected, compound } = selfTouchCheck(body, id);
  if (ok) {
    process.stdout.write(`SELF-TOUCH ${file}: ok (Touches includes ${expected} without (new))
`);
    return 0;
  }
  if (compound) {
    process.stdout.write(`SELF-TOUCH ${file}: COMPOUND (aggregate \u2014 Touches delegate to children; no self-file needed)
`);
    return 0;
  }
  process.stdout.write(`SELF-TOUCH ${file}: MISSING ${expected} (without (new)) in ## Touches \u2014 not dispatchable
`);
  return 1;
}
function mainSelfTouchScan(args) {
  let root = null;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--self-touch-scan") continue;
    if (args[i] === "--root") {
      root = args[++i];
      continue;
    }
  }
  const rootDir = root ? path6.resolve(root) : repoRoot(process.cwd());
  const rows = scanReadyTasksSelfTouch(path6.join(rootDir, "tasks"));
  const missing = rows.filter((r) => !r.ok && !r.compound);
  for (const r of rows) {
    if (r.ok) process.stdout.write(`  ok:      ${r.id} (touches ${r.expected})
`);
    else if (r.compound) process.stdout.write(`  COMPOUND:${r.id} (aggregate \u2014 Touches delegate to children; no self-file needed)
`);
    else process.stdout.write(`  MISSING: ${r.id} (expected ${r.expected} in ## Touches without (new))
`);
  }
  process.stdout.write(
    `SELF-TOUCH-SCAN: ${rows.length} ready task(s), ${missing.length} missing self-file entry \u2014 ` + (missing.length === 0 ? "all dispatchable" : "NOT all dispatchable (add tasks/<id>.md to each ## Touches)") + "\n"
  );
  return missing.length === 0 ? 0 : 1;
}
function mainCheckPair(args) {
  let root = null;
  const files = [];
  const outerInflight = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--check-pair") continue;
    if (args[i] === "--root") {
      root = args[++i];
      continue;
    }
    if (args[i] === "--outer-inflight") {
      const v = args[++i];
      if (v) outerInflight.push(v);
      continue;
    }
    files.push(args[i]);
  }
  if (files.length !== 2) {
    usage();
    return 2;
  }
  for (const f of files) {
    if (!fs5.existsSync(f)) {
      process.stderr.write(`ERROR: charter not found: ${f}
`);
      return 2;
    }
  }
  const expandRoot = root ? path6.resolve(root) : repoRoot(path6.resolve(path6.dirname(files[0])));
  const A = parseTouches(fs5.readFileSync(files[0], "utf8"));
  const B = parseTouches(fs5.readFileSync(files[1], "utf8"));
  const expand = (globs) => expandGlobs(globs, expandRoot);
  const r = checkDispatchEligibility(A, B, outerInflight, expand);
  if (r.disjoint) {
    process.stdout.write(`DISJOINT: ${files[0]} \u2225 ${files[1]} \u2014 safe to batch (${r.reason})
`);
    return 0;
  }
  const tail = r.overlaps.length ? ` [overlap: ${r.overlaps.join(", ")}]` : "";
  process.stdout.write(`OVERLAP: ${files[0]} \u2717 ${files[1]} \u2014 must serialize (${r.reason})${tail}
`);
  return 1;
}
function mainRuntimeDirty(args) {
  let taskId = null;
  let root = null;
  const paths = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--runtime-dirty") continue;
    if (args[i] === "--task") {
      taskId = args[++i];
      continue;
    }
    if (args[i] === "--root") {
      root = args[++i];
      continue;
    }
    paths.push(args[i]);
  }
  if (!taskId) {
    process.stderr.write(`touches-orthogonality-check: --runtime-dirty requires --task <id>
`);
    return 2;
  }
  const rootDir = root ? path6.resolve(root) : repoRoot(process.cwd());
  const taskFile = path6.join(rootDir, "tasks", `${taskId}.md`);
  if (!fs5.existsSync(taskFile)) {
    process.stderr.write(`touches-orthogonality-check: task file not found: ${taskFile}
`);
    return 2;
  }
  const selfDir = path6.dirname(fileURLToPath3(import.meta.url));
  const rtPatterns = loadRuntimeArtifactPatterns2(selfDir) ?? [];
  const r = checkBenignRuntimeDirty(fs5.readFileSync(taskFile, "utf8"), paths, rtPatterns);
  if (r.benign) {
    process.stdout.write(`BENIGN (${r.reason})
`);
    return 0;
  }
  const tail = r.violations.length ? ` [${r.violations.map((v) => `${v.path}: ${v.why}`).join(", ")}]` : "";
  process.stdout.write(`NOT-BENIGN ${r.reason}${tail}
`);
  return 1;
}
async function main(argv) {
  const args = argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) helpExit("usage: touches-orthogonality-check.ts [--root <dir>] <charterA.md> <charterB.md> | --check-pair | --resolve | --self-touch | --self-touch-scan | --runtime-dirty --task <id>");
  if (args.includes("--runtime-dirty")) return mainRuntimeDirty(args);
  if (args.includes("--self-touch-scan")) return mainSelfTouchScan(args);
  if (args.includes("--self-touch")) return mainSelfTouch(args);
  if (args.includes("--check-pair")) return mainCheckPair(args);
  if (args.includes("--resolve")) return mainResolve(args);
  let root = null;
  const files = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--root") {
      root = args[++i];
      continue;
    }
    files.push(args[i]);
  }
  if (files.length !== 2) {
    usage();
    return 2;
  }
  for (const f of files) {
    if (!fs5.existsSync(f)) {
      process.stderr.write(`ERROR: charter not found: ${f}
`);
      return 2;
    }
  }
  const expandRoot = root ? path6.resolve(root) : repoRoot(path6.resolve(path6.dirname(files[0])));
  const A = parseTouches(fs5.readFileSync(files[0], "utf8"));
  const B = parseTouches(fs5.readFileSync(files[1], "utf8"));
  const expand = (globs) => expandGlobs(globs, expandRoot);
  const r = checkTouchesPair(A, B, expand);
  if (r.disjoint) {
    process.stdout.write(`DISJOINT: ${files[0]} \u2225 ${files[1]} \u2014 safe to batch (${r.reason})
`);
    return 0;
  }
  const tail = r.overlaps.length ? ` [overlap: ${r.overlaps.join(", ")}]` : "";
  process.stdout.write(`OVERLAP: ${files[0]} \u2717 ${files[1]} \u2014 must serialize (${r.reason})${tail}
`);
  return 1;
}
if (isDirectEntry(import.meta, void 0, "touches-orthogonality-check")) {
  main(process.argv).then((code) => process.exit(code));
}

// .tmp-dist-publish-worktrees/publish-5xBrmt/scripts/task-schema.ts
var STATUS_WORDS = "pending|resolved|deferred|applied|rejected";
function frontmatterStatus(fm) {
  const s = fm && typeof fm === "object" && !Array.isArray(fm) ? fm.status : void 0;
  return typeof s === "string" && s.trim() !== "" ? s.trim() : null;
}
var STATUS_MIRROR_RE = new RegExp(`^Status mirror:\\s*\`?(${STATUS_WORDS})\`?\\s*$`, "im");

// .tmp-dist-publish-worktrees/publish-5xBrmt/scripts/fast-mode-telemetry.ts
import fs8 from "node:fs";
import os from "node:os";
import path9 from "node:path";
import { execFileSync as execFileSync2 } from "node:child_process";

// .tmp-dist-publish-worktrees/publish-5xBrmt/scripts/median.ts
function median(xs) {
  const s = xs.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (s.length === 0) return null;
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

// .tmp-dist-publish-worktrees/publish-5xBrmt/scripts/workflow-event-schema.mjs
import fs6 from "node:fs";
import path7 from "node:path";
import readline from "node:readline";
import { execSync } from "node:child_process";
import { fileURLToPath as fileURLToPath4 } from "node:url";
var SCHEMA_VERSION = "1";
var VALID_STAGES = Object.freeze([
  // execute-milestone.js phase boundaries
  "Verify",
  "Prepared",
  "Build",
  "Build-Evidence",
  "Audit",
  "Gate",
  "Reconcile",
  "Land",
  // prepare-milestone.js phase boundaries
  "Admission",
  "Preflight",
  "ProposalAuthors",
  "Adjudicate",
  "ProposalReview",
  "PlanAuthor",
  "PlanCheck",
  "Receipt",
  // fast-mode (direct, non-workflow) execution — gap-fast-mode-no-telemetry (2026-08-02).
  // Single "Fast" stage; start/end distinguished by the A1b `eventKind` extra field
  // ('start'/'end'), matching execute-milestone.js `_emitStageEvent`'s convention. Purely
  // additive — SCHEMA_VERSION is NOT bumped (M207 additive-growth precedent).
  "Fast"
]);
var VALID_OUTCOMES = Object.freeze([
  "done",
  "needs-human",
  // prepare-milestone phase boundaries (Preflight/ProposalAuthors/Adjudicate/PlanAuthor/
  // PlanCheck/Receipt) and execute-milestone's Prepared phase return `revision-needed` when a
  // deterministic re-run may suffice — a gateable rejection, not a hard human block. The A2
  // prepared-failure / m195-stale-prepared fixtures encode it as the Prepared outcome. Purely
  // additive — SCHEMA_VERSION is NOT bumped (M207 additive-growth precedent).
  "revision-needed",
  "skipped",
  "error",
  // fast-mode (direct) execution — gap-fast-mode-no-telemetry (2026-08-02): a task abandoned
  // without a completion commit (start emitted, --task-end never reached with a terminal
  // outcome). Purely additive — SCHEMA_VERSION is NOT bumped.
  "abandoned",
  // gap-over90-clock-measures-queue-time-not-work-time: a task whose open bracket was closed on a
  // touches-overlap DEFER (the queue-time exclusion). NOT a terminal outcome — the task will be
  // re-`--task-start`ed when work actually begins. aggregate() routes deferred pairs to a separate
  // `deferred[]` array (never `tasks[]`), so a defer-close can never pollute throughput and never
  // leaves a bracket in inProgress (OVER90's clock therefore excludes the queue segment). Purely
  // additive — SCHEMA_VERSION is NOT bumped.
  "deferred"
]);
var VALID_WAIT_REASONS = Object.freeze([
  "admission-contention",
  "cache-hit",
  "prepared-blocked"
]);
var VALID_ISOLATION_MODES = Object.freeze(["worktree"]);
var VALID_DISPATCH_MODES = Object.freeze(["serial", "concurrent"]);
var VALID_EVENT_KINDS = Object.freeze(["start", "end", "impl-complete", "blocked"]);
var IMPL_COMPLETE_EVENT_KIND = "impl-complete";
var REQUIRED_FIELDS = Object.freeze([
  "schemaVersion",
  "runId",
  "candidateId",
  "taskId",
  "stage",
  "attempt",
  "timing",
  "agentLabel",
  "commandIdentity",
  "executionCwd",
  "worktreePath",
  "baseCommit",
  "candidateCommit",
  "outcome",
  "waitReason",
  "resourceClaim",
  "observedWrites",
  "isolationMode",
  "dispatchMode",
  "recordedAtMs"
]);
function validateEvent(obj, lineNumber) {
  if (obj == null || typeof obj !== "object" || Array.isArray(obj)) {
    return { ok: false, error: "event must be a non-null object", lineNumber };
  }
  for (const field2 of REQUIRED_FIELDS) {
    if (!(field2 in obj)) {
      return { ok: false, error: `missing required field "${field2}"`, lineNumber };
    }
  }
  if (obj.schemaVersion !== SCHEMA_VERSION) {
    return {
      ok: false,
      error: `schemaVersion "${obj.schemaVersion}" is not "${SCHEMA_VERSION}"`,
      lineNumber
    };
  }
  if (typeof obj.runId !== "string") {
    return { ok: false, error: `runId must be a string`, lineNumber };
  }
  if (typeof obj.candidateId !== "string") {
    return { ok: false, error: `candidateId must be a string`, lineNumber };
  }
  if (typeof obj.taskId !== "string") {
    return { ok: false, error: `taskId must be a string`, lineNumber };
  }
  if (typeof obj.stage !== "string") {
    return { ok: false, error: `stage must be a string`, lineNumber };
  }
  if (!VALID_STAGES.includes(obj.stage)) {
    return {
      ok: false,
      error: `invalid stage "${obj.stage}"; must be one of: ${VALID_STAGES.join(", ")}`,
      lineNumber
    };
  }
  if (typeof obj.attempt !== "number") {
    return { ok: false, error: `attempt must be a number`, lineNumber };
  }
  if (obj.timing == null || typeof obj.timing !== "object" || Array.isArray(obj.timing)) {
    return { ok: false, error: `timing must be a non-null object`, lineNumber };
  }
  for (const tf of ["queuedAtMs", "startedAtMs", "endedAtMs"]) {
    if (!(tf in obj.timing)) {
      return { ok: false, error: `timing.${tf} is required`, lineNumber };
    }
    const tv = obj.timing[tf];
    if (tv !== null && typeof tv !== "number") {
      return { ok: false, error: `timing.${tf} must be a number or null`, lineNumber };
    }
  }
  if (typeof obj.agentLabel !== "string") {
    return { ok: false, error: `agentLabel must be a string`, lineNumber };
  }
  if (obj.commandIdentity !== null && typeof obj.commandIdentity !== "string") {
    return { ok: false, error: `commandIdentity must be a string or null`, lineNumber };
  }
  if (typeof obj.executionCwd !== "string") {
    return { ok: false, error: `executionCwd must be a string`, lineNumber };
  }
  if (obj.worktreePath !== null && typeof obj.worktreePath !== "string") {
    return { ok: false, error: `worktreePath must be a string or null`, lineNumber };
  }
  if (obj.baseCommit !== null && typeof obj.baseCommit !== "string") {
    return { ok: false, error: `baseCommit must be a string or null`, lineNumber };
  }
  if (obj.candidateCommit !== null && typeof obj.candidateCommit !== "string") {
    return { ok: false, error: `candidateCommit must be a string or null`, lineNumber };
  }
  if (obj.outcome !== null && !VALID_OUTCOMES.includes(obj.outcome)) {
    return {
      ok: false,
      error: `invalid outcome "${obj.outcome}"; must be one of: ${VALID_OUTCOMES.join(", ")} or null`,
      lineNumber
    };
  }
  if (obj.outcome !== null && typeof obj.outcome !== "string") {
    return { ok: false, error: `outcome must be a string or null`, lineNumber };
  }
  if (obj.waitReason !== null && typeof obj.waitReason !== "string") {
    return { ok: false, error: `waitReason must be a string or null`, lineNumber };
  }
  if (obj.waitReason !== null && !VALID_WAIT_REASONS.includes(obj.waitReason)) {
    return {
      ok: false,
      error: `invalid waitReason "${obj.waitReason}"; must be one of: ${VALID_WAIT_REASONS.join(", ")} or null`,
      lineNumber
    };
  }
  if (obj.resourceClaim !== null && typeof obj.resourceClaim !== "string") {
    return { ok: false, error: `resourceClaim must be a string or null`, lineNumber };
  }
  if (!Array.isArray(obj.observedWrites)) {
    return { ok: false, error: `observedWrites must be an array`, lineNumber };
  }
  for (let i = 0; i < obj.observedWrites.length; i++) {
    if (typeof obj.observedWrites[i] !== "string") {
      return {
        ok: false,
        error: `observedWrites[${i}] must be a string`,
        lineNumber
      };
    }
  }
  if (obj.isolationMode !== null && typeof obj.isolationMode !== "string") {
    return { ok: false, error: `isolationMode must be a string or null`, lineNumber };
  }
  if (obj.isolationMode !== null && !VALID_ISOLATION_MODES.includes(obj.isolationMode)) {
    return {
      ok: false,
      error: `invalid isolationMode "${obj.isolationMode}"; must be one of: ${VALID_ISOLATION_MODES.join(", ")} or null`,
      lineNumber
    };
  }
  if (obj.dispatchMode !== null && typeof obj.dispatchMode !== "string") {
    return { ok: false, error: `dispatchMode must be a string or null`, lineNumber };
  }
  if (obj.dispatchMode !== null && !VALID_DISPATCH_MODES.includes(obj.dispatchMode)) {
    return {
      ok: false,
      error: `invalid dispatchMode "${obj.dispatchMode}"; must be one of: ${VALID_DISPATCH_MODES.join(", ")} or null`,
      lineNumber
    };
  }
  if (typeof obj.recordedAtMs !== "number") {
    return { ok: false, error: `recordedAtMs must be a number`, lineNumber };
  }
  return { ok: true, event: (
    /** @type {StageEvent} */
    obj
  ) };
}
function emitEvent(event) {
  const sorted = {};
  for (const key of Object.keys(event).sort()) {
    sorted[key] = event[key];
  }
  return JSON.stringify(sorted);
}
async function* parseEventStream(jsonlPath) {
  const stream = fs6.createReadStream(jsonlPath, { encoding: "utf8" });
  const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });
  let lineNumber = 0;
  try {
    for await (const line of rl) {
      lineNumber++;
      if (line.trim() === "") continue;
      let parsed;
      try {
        parsed = JSON.parse(line);
      } catch (e) {
        yield { ok: false, error: `JSON parse error at line ${lineNumber}: ${e.message}`, lineNumber };
        continue;
      }
      const result = validateEvent(parsed, lineNumber);
      yield result;
    }
  } finally {
    rl.close();
    try {
      stream.destroy();
    } catch (_) {
    }
  }
}
function selftest() {
  const st = createSelftest({ flavor: "cases" });
  const check = st.check;
  const validEvent = {
    schemaVersion: "1",
    runId: "M248",
    candidateId: "M248-DIR-124",
    taskId: "DIR-124-A1a",
    stage: "Build",
    attempt: 0,
    timing: { queuedAtMs: 1e3, startedAtMs: 1100, endedAtMs: null },
    agentLabel: "build-agent",
    commandIdentity: "tsx script.ts",
    executionCwd: "/home/user/work/quay",
    worktreePath: null,
    baseCommit: "abc123def",
    candidateCommit: null,
    outcome: null,
    waitReason: null,
    resourceClaim: null,
    observedWrites: [],
    isolationMode: null,
    dispatchMode: "serial",
    recordedAtMs: 2e3
  };
  const vr1 = validateEvent(validEvent);
  check("validate-valid-event", vr1.ok, `ok=${vr1.ok}`);
  const emitted = emitEvent(validEvent);
  check("emit-is-string", typeof emitted === "string", `type=${typeof emitted}`);
  check("emit-single-line", !emitted.includes("\n"), "no embedded newline");
  const emitted2 = emitEvent(validEvent);
  check("emit-deterministic", emitted === emitted2, "two calls \u2192 byte-identical");
  const reparsed = JSON.parse(emitted);
  const vr2 = validateEvent(reparsed);
  check("roundtrip-validate", vr2.ok, `ok=${vr2.ok}`);
  check("roundtrip-stage", vr2.ok && vr2.event.stage === "Build", `stage=${vr2.ok ? vr2.event.stage : "N/A"}`);
  check("roundtrip-schemaVersion", vr2.ok && vr2.event.schemaVersion === "1", "schemaVersion preserved");
  const sortedKeys = Object.keys(validEvent).sort();
  const firstKey = sortedKeys[0];
  check("emit-sorted-keys", emitted.startsWith(`{"${firstKey}":`), `starts with "${firstKey}"`);
  const missingFieldResult = validateEvent({ runId: "M248" });
  check(
    "reject-missing-field",
    !missingFieldResult.ok && missingFieldResult.error.includes("schemaVersion"),
    `error="${missingFieldResult.error}"`
  );
  const wrongTypeEvent = { ...validEvent, attempt: "0" };
  const wrongTypeResult = validateEvent(wrongTypeEvent);
  check(
    "reject-wrong-type",
    !wrongTypeResult.ok && wrongTypeResult.error.includes("attempt"),
    `error="${wrongTypeResult.error}"`
  );
  const invalidStageEvent = { ...validEvent, stage: "UnknownPhase" };
  const invalidStageResult = validateEvent(invalidStageEvent);
  check(
    "reject-invalid-stage",
    !invalidStageResult.ok && invalidStageResult.error.includes("UnknownPhase"),
    `error="${invalidStageResult.error}"`
  );
  const wrongVersionEvent = { ...validEvent, schemaVersion: "2" };
  const wrongVersionResult = validateEvent(wrongVersionEvent);
  check(
    "reject-wrong-version",
    !wrongVersionResult.ok && wrongVersionResult.error.includes('"2"'),
    `error="${wrongVersionResult.error}"`
  );
  const badOutcomeEvent = { ...validEvent, outcome: "unknown" };
  const badOutcomeResult = validateEvent(badOutcomeEvent);
  check(
    "reject-invalid-outcome",
    !badOutcomeResult.ok && badOutcomeResult.error.includes("unknown"),
    `error="${badOutcomeResult.error}"`
  );
  for (const s of VALID_STAGES) {
    const se = { ...validEvent, stage: s };
    const r = validateEvent(se);
    check(`stage-${s}`, r.ok, `ok=${r.ok}`);
  }
  for (const o of VALID_OUTCOMES) {
    const oe = { ...validEvent, outcome: o };
    const r = validateEvent(oe);
    check(`outcome-${o}`, r.ok, `ok=${r.ok}`);
  }
  const nullOutcomeResult = validateEvent({ ...validEvent, outcome: null });
  check("outcome-null", nullOutcomeResult.ok, `ok=${nullOutcomeResult.ok}`);
  for (const w of VALID_WAIT_REASONS) {
    const we = { ...validEvent, waitReason: w };
    const r = validateEvent(we);
    check(`waitReason-${w}`, r.ok, `ok=${r.ok}`);
  }
  for (const im of VALID_ISOLATION_MODES) {
    const ie = { ...validEvent, isolationMode: im };
    const r = validateEvent(ie);
    check(`isolationMode-${im}`, r.ok, `ok=${r.ok}`);
  }
  for (const dm of VALID_DISPATCH_MODES) {
    const de = { ...validEvent, dispatchMode: dm };
    const r = validateEvent(de);
    check(`dispatchMode-${dm}`, r.ok, `ok=${r.ok}`);
  }
  check(
    "impl-complete-kind-declared",
    IMPL_COMPLETE_EVENT_KIND === "impl-complete" && VALID_EVENT_KINDS.includes(IMPL_COMPLETE_EVENT_KIND),
    `VALID_EVENT_KINDS carries "${IMPL_COMPLETE_EVENT_KIND}"`
  );
  const implCompleteEvent = { ...validEvent, eventKind: IMPL_COMPLETE_EVENT_KIND, timing: { queuedAtMs: null, startedAtMs: null, endedAtMs: null } };
  const icr = validateEvent(implCompleteEvent);
  check("impl-complete-event-validates", icr.ok, `ok=${icr.ok} (extra eventKind field, timing null)`);
  const nullCmdResult = validateEvent({ ...validEvent, commandIdentity: null });
  check("commandIdentity-null", nullCmdResult.ok, `ok=${nullCmdResult.ok}`);
  const extraEvent = { ...validEvent, futureField: "hello", anotherExtra: 42 };
  const extraResult = validateEvent(extraEvent);
  check("forward-compat-extra-fields", extraResult.ok, `ok=${extraResult.ok} (futureField, anotherExtra)`);
  const missingRecorded = { ...validEvent };
  delete missingRecorded.recordedAtMs;
  const missingRecordedResult = validateEvent(missingRecorded);
  check(
    "reject-missing-recordedAtMs",
    !missingRecordedResult.ok && missingRecordedResult.error.includes("recordedAtMs"),
    `error="${missingRecordedResult.error}"`
  );
  const badWritesEvent = { ...validEvent, observedWrites: ["file1.md", 42] };
  const badWritesResult = validateEvent(badWritesEvent);
  check(
    "reject-non-string-observedWrites",
    !badWritesResult.ok && badWritesResult.error.includes("observedWrites[1]"),
    `error="${badWritesResult.error}"`
  );
  const badTimingEvent = { ...validEvent, timing: { queuedAtMs: 1e3 } };
  const badTimingResult = validateEvent(badTimingEvent);
  check(
    "reject-missing-timing-startedAtMs",
    !badTimingResult.ok && badTimingResult.error.includes("timing.startedAtMs"),
    `error="${badTimingResult.error}"`
  );
  const badTimingTypeEvent = { ...validEvent, timing: { queuedAtMs: 1e3, startedAtMs: "not-a-number", endedAtMs: null } };
  const badTimingTypeResult = validateEvent(badTimingTypeEvent);
  check(
    "reject-wrong-type-timing",
    !badTimingTypeResult.ok && badTimingTypeResult.error.includes("timing.startedAtMs must be a number or null"),
    `error="${badTimingTypeResult.error}"`
  );
  const unorderedEvent = {};
  for (const k of [...REQUIRED_FIELDS].reverse()) {
    unorderedEvent[k] = validEvent[k] !== void 0 ? validEvent[k] : null;
  }
  unorderedEvent.schemaVersion = "1";
  unorderedEvent.attempt = 0;
  unorderedEvent.recordedAtMs = 2e3;
  const unorderedEmitted = emitEvent(unorderedEvent);
  check(
    "emit-insertion-order-independent",
    unorderedEmitted === emitted,
    "reverse insertion order \u2192 same output"
  );
  const passedCount = (() => {
    return st.allPassed;
  })();
  return st.report();
}
function findRepoRoot() {
  const scriptDir = path7.dirname(fileURLToPath4(import.meta.url));
  let dir = path7.resolve(scriptDir);
  for (let i = 0; i < 10; i++) {
    if (fs6.existsSync(path7.join(dir, ".quay", "config.yml"))) return dir;
    const parent = path7.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  try {
    return execSync("git rev-parse --show-toplevel", { encoding: "utf8", timeout: 5e3 }).trim();
  } catch (_) {
    return process.cwd();
  }
}
async function main2(argv) {
  const args = argv.slice(2);
  if (args.includes("--selftest")) {
    return selftest() ? 0 : 1;
  }
  if (args.includes("--validate")) {
    const idx = args.indexOf("--validate");
    const fpath = args[idx + 1];
    if (!fpath) {
      console.error("Usage: node workflow-event-schema.mjs --validate <file>");
      return 1;
    }
    if (!fs6.existsSync(fpath)) {
      console.error(`File not found: ${fpath}`);
      return 1;
    }
    let total = 0;
    let validCount = 0;
    let invalidCount = 0;
    try {
      for await (const result of parseEventStream(fpath)) {
        total++;
        if (result.ok) {
          validCount++;
        } else {
          invalidCount++;
          console.error(`Line ${result.lineNumber}: ${result.error}`);
        }
      }
    } catch (e) {
      console.error(`Error reading file: ${e.message}`);
      return 1;
    }
    console.log(`Validated ${fpath}: ${total} total, ${validCount} valid, ${invalidCount} invalid`);
    return invalidCount === 0 ? 0 : 1;
  }
  if (args.includes("--json")) {
    const chunks = [];
    try {
      for await (const chunk of process.stdin) {
        chunks.push(chunk);
      }
    } catch (_) {
      console.error("Error reading stdin");
      return 1;
    }
    const input = chunks.join("");
    if (input.trim() === "") {
      console.log(JSON.stringify({ ok: false, error: "empty input" }));
      return 1;
    }
    let parsed;
    try {
      parsed = JSON.parse(input);
    } catch (e) {
      console.log(JSON.stringify({ ok: false, error: `JSON parse error: ${e.message}` }));
      return 1;
    }
    const result = validateEvent(parsed);
    console.log(JSON.stringify(result));
    return result.ok ? 0 : 1;
  }
  if (args.includes("--emit-event")) {
    const idx = args.indexOf("--emit-event");
    const jsonArg = args[idx + 1];
    if (!jsonArg) {
      console.error("Usage: node workflow-event-schema.mjs --emit-event '<json>'");
      return 0;
    }
    let event;
    try {
      event = JSON.parse(jsonArg);
    } catch (e) {
      console.error(`Invalid JSON: ${e.message}`);
      return 0;
    }
    const validation = validateEvent(event);
    if (!validation.ok) {
      console.error(`Validation failed: ${validation.error}`);
      return 0;
    }
    const runId = validation.event.runId;
    if (!runId || typeof runId !== "string") {
      console.error("event.runId is missing or not a string");
      return 0;
    }
    const repoRoot2 = findRepoRoot();
    const eventsDir = process.env.WORKFLOW_EVENTS_DIR || path7.join(repoRoot2, ".workflow-events");
    try {
      if (!fs6.existsSync(eventsDir)) {
        fs6.mkdirSync(eventsDir, { recursive: true });
      }
    } catch (e) {
      console.error(`Cannot create .workflow-events/ directory: ${e.message}`);
      return 0;
    }
    const logPath = path7.join(eventsDir, `${runId}.jsonl`);
    const line = emitEvent(validation.event) + "\n";
    try {
      fs6.appendFileSync(logPath, line, "utf8");
    } catch (e) {
      console.error(`Cannot write to event log: ${e.message}`);
      return 0;
    }
    return 0;
  }
  if (args.length === 0 || args.includes("--help") || args.includes("-h")) {
    console.log("workflow-event-schema.mjs \u2014 stage-event schema v1");
    console.log("Usage:");
    console.log("  node workflow-event-schema.mjs --validate <file>    Validate a JSONL file");
    console.log("  node workflow-event-schema.mjs --selftest            Run internal smoke test");
    console.log("  node workflow-event-schema.mjs --json                Validate JSON from stdin");
    console.log("  node workflow-event-schema.mjs --emit-event '<json>' Emit event to .workflow-events/");
    console.log("");
    console.log("Exports (for import): SCHEMA_VERSION, VALID_STAGES, VALID_OUTCOMES,");
    console.log("  VALID_WAIT_REASONS, VALID_ISOLATION_MODES, VALID_DISPATCH_MODES,");
    console.log("  REQUIRED_FIELDS, validateEvent, parseEventStream, emitEvent");
    return 0;
  }
  console.error(`Unknown arguments: ${args.join(" ")}`);
  console.error("Use --help for usage.");
  return 0;
}
if (isDirectEntry(import.meta, process.argv[1], "workflow-event-schema")) {
  main2(process.argv).then((code) => process.exit(code));
}

// .tmp-dist-publish-worktrees/publish-5xBrmt/scripts/fast-mode-telemetry.ts
var { resolveWorktreeNamespace: resolveWorktreeNamespace2 } = await acquireCoreSrc(
  () => Promise.resolve().then(() => (init_worktree_namespace(), worktree_namespace_exports)),
  "core/worktree-namespace.ts"
);
var { isStartLike: isStartLike2, isEndLike: isEndLike2 } = await acquireCoreSrc(
  () => Promise.resolve().then(() => (init_start_end_like(), start_end_like_exports)),
  "kernel/start-end-like.ts"
);
var FAST_MODE_STAGE = "Fast";
var FAST_MODE_AGENT_LABEL = "fast-mode";
function getBaseCommit(root) {
  try {
    return execFileSync2("git", ["-C", root, "rev-parse", "HEAD"], {
      encoding: "utf8",
      timeout: 5e3,
      stdio: ["ignore", "pipe", "ignore"]
    }).trim();
  } catch {
    return null;
  }
}
function processAlive(runId) {
  return processAliveInCmdlines(snapshotProcCmdlines(), runId);
}
function processAliveNeedle(runId) {
  if (!runId || String(runId).length < 4) return null;
  const parts = String(runId).split("-");
  const needle = parts.length >= 2 ? parts.slice(-2).join("-") : String(runId);
  return needle.length < 4 ? null : needle;
}
function snapshotProcCmdlines() {
  const cmdlines = [];
  try {
    const procs = fs8.readdirSync("/proc").filter((d) => /^\d+$/.test(d));
    for (const pid of procs) {
      try {
        cmdlines.push(fs8.readFileSync(`/proc/${pid}/cmdline`, "utf8").replace(/\0/g, " "));
      } catch (_) {
      }
    }
  } catch (_) {
  }
  return cmdlines;
}
function processAliveInCmdlines(cmdlines, runId) {
  const needle = processAliveNeedle(runId);
  if (needle == null) return false;
  for (const cmd of cmdlines) {
    if (cmd.includes(needle)) return true;
  }
  return false;
}
var SUBAGENT_TRANSCRIPT_RE = /^agent-.+\.jsonl$/;
var TRANSCRIPT_LIVENESS_WINDOW_MS = 30 * 60 * 1e3;
function claudeProjectsSlug(root) {
  return String(root).replace(/\//g, "-");
}
function subagentTranscriptAlive(root, taskId, { projectsDir = null, nowMs = Date.now(), windowMs = TRANSCRIPT_LIVENESS_WINDOW_MS } = {}) {
  if (!root || !taskId) return false;
  let projDir;
  try {
    const base = projectsDir ?? path9.join(os.homedir(), ".claude", "projects");
    projDir = path9.join(base, claudeProjectsSlug(root));
  } catch (_) {
    return false;
  }
  let sessions;
  try {
    sessions = fs8.readdirSync(projDir, { withFileTypes: true });
  } catch (_) {
    return false;
  }
  const needleFile = `tasks/${taskId}.md`;
  const needleWorktrees = [];
  try {
    const namespaceDir = resolveWorktreeNamespace2(root).dir;
    needleWorktrees.push(`${namespaceDir}/${taskId}`);
    needleWorktrees.push(`${path9.basename(namespaceDir)}/${taskId}`);
  } catch (_) {
  }
  const cutoff = nowMs - windowMs;
  for (const sess of sessions) {
    if (!sess || !sess.isDirectory()) continue;
    const subDir = path9.join(projDir, sess.name, "subagents");
    let files;
    try {
      files = fs8.readdirSync(subDir);
    } catch (_) {
      continue;
    }
    for (const f of files) {
      if (!SUBAGENT_TRANSCRIPT_RE.test(f)) continue;
      const fp = path9.join(subDir, f);
      let mtimeMs;
      try {
        mtimeMs = fs8.statSync(fp).mtimeMs;
      } catch (_) {
        continue;
      }
      if (!Number.isFinite(mtimeMs) || mtimeMs < cutoff) continue;
      if (transcriptReferencesTask(fp, needleFile, needleWorktrees)) return true;
    }
  }
  return false;
}
function transcriptReferencesTask(fp, needleFile, needleWorktrees) {
  let text;
  try {
    const fd = fs8.openSync(fp, "r");
    try {
      const buf = Buffer.alloc(64 * 1024);
      const n = fs8.readSync(fd, buf, 0, buf.length, 0);
      text = buf.subarray(0, n).toString("utf8");
    } finally {
      fs8.closeSync(fd);
    }
  } catch (_) {
    return false;
  }
  return text.includes(needleFile) || needleWorktrees.some((n) => text.includes(n));
}
function isBranchMerged(root, taskId) {
  const branch = `task/${taskId}`;
  try {
    execFileSync2("git", ["-C", root, "rev-parse", "--verify", "--quiet", `refs/heads/${branch}`], {
      stdio: "ignore",
      timeout: 5e3
    });
    execFileSync2("git", ["-C", root, "merge-base", "--is-ancestor", branch, "HEAD"], {
      stdio: "ignore",
      timeout: 5e3
    });
    return true;
  } catch {
    return false;
  }
}
function parseWorktreePorcelain(text) {
  const worktrees = [];
  let cur = null;
  for (const line of String(text ?? "").split("\n")) {
    if (line.startsWith("worktree ")) {
      cur = { path: line.slice("worktree ".length), branch: null };
      worktrees.push(cur);
    } else if (line.startsWith("branch ") && cur) {
      cur.branch = line.slice("branch ".length);
    }
  }
  return worktrees;
}
function listWorktrees(root) {
  try {
    const out = execFileSync2("git", ["-C", root, "-c", "core.quotepath=false", "worktree", "list", "--porcelain"], {
      encoding: "utf8",
      timeout: 5e3,
      stdio: ["ignore", "pipe", "ignore"]
    });
    return parseWorktreePorcelain(out);
  } catch {
    return [];
  }
}
function listTaskIds(root) {
  try {
    return fs8.readdirSync(path9.join(root, "tasks")).filter((f) => f.endsWith(".md")).map((f) => f.slice(0, -".md".length));
  } catch {
    return [];
  }
}
function taskIdFromBranch(branch) {
  const m = /^(?:refs\/heads\/)?task\/(.+)$/.exec(branch ?? "");
  return m ? m[1] : null;
}
function taskIdFromBranchRef(branch, taskIdSet) {
  const prefixed = taskIdFromBranch(branch);
  if (prefixed != null) return prefixed;
  if (!branch) return null;
  const short = branch.startsWith("refs/heads/") ? branch.slice("refs/heads/".length) : branch;
  if (short && taskIdSet && taskIdSet.has(short)) return short;
  return null;
}
function taskIdFromWorktree(worktree, taskIdSet) {
  if (!worktree) return null;
  const branchId = taskIdFromBranchRef(worktree.branch, taskIdSet);
  if (branchId != null) return branchId;
  const cand = worktree.path ? path9.basename(worktree.path) : null;
  if (cand && taskIdSet && taskIdSet.has(cand)) return cand;
  return null;
}
function isQuayWorktreePath(worktreePath, root) {
  if (!worktreePath || !root) return false;
  const mainRoot = path9.resolve(root);
  const wt = path9.resolve(worktreePath);
  if (wt === mainRoot) return false;
  let namespace;
  try {
    namespace = resolveWorktreeNamespace2(mainRoot).dir;
  } catch (_) {
    return false;
  }
  return wt.startsWith(namespace + path9.sep);
}
function detectWorktreeLeaks(worktrees, { isMerged, isQuayWorktree } = {}) {
  const leaks = [];
  for (const wt of worktrees ?? []) {
    if (!wt || !wt.path || !wt.branch) continue;
    const taskId = taskIdFromBranch(wt.branch);
    if (!taskId) continue;
    if (isQuayWorktree && !isQuayWorktree(wt.path)) continue;
    if (isMerged && isMerged(taskId)) {
      leaks.push({ taskId, path: wt.path, branch: wt.branch });
    }
  }
  leaks.sort((a, b) => a.taskId.localeCompare(b.taskId));
  return leaks;
}
function makeFirstKnownCommitMsByTask(root) {
  const branchFirstCommitMs = /* @__PURE__ */ new Map();
  const mergeFirstCommitMs = /* @__PURE__ */ new Map();
  try {
    const taskIdSet = new Set(listTaskIds(root));
    const refs = execFileSync2(
      "git",
      ["-C", root, "for-each-ref", "--format=%(refname:short)", "refs/heads/"],
      { encoding: "utf8", timeout: 1e4, stdio: ["ignore", "pipe", "ignore"] }
    ).split("\n").map((s) => s.trim()).filter(Boolean);
    for (const ref of refs) {
      const taskId = taskIdFromBranchRef(ref, taskIdSet);
      if (!taskId) continue;
      const out = execFileSync2(
        "git",
        ["-C", root, "log", "--reverse", "--format=%ct", ref, "^master"],
        { encoding: "utf8", timeout: 5e3, stdio: ["ignore", "pipe", "ignore"] }
      );
      const line = out.trim().split("\n")[0];
      if (line && /^\d+$/.test(line)) {
        const ms = Number(line) * 1e3;
        const prev = branchFirstCommitMs.get(taskId);
        if (prev == null || ref.startsWith("task/")) branchFirstCommitMs.set(taskId, ms);
      }
    }
  } catch (_) {
  }
  try {
    const out = execFileSync2(
      "git",
      ["-C", root, "log", "--all", "--format=%ct%x1e%s", "--merges"],
      { encoding: "utf8", timeout: 1e4, stdio: ["ignore", "pipe", "ignore"] }
    );
    for (const line of out.split("\n")) {
      const sep = line.indexOf("");
      if (sep < 1) continue;
      const t = Number(line.slice(0, sep));
      if (!Number.isFinite(t)) continue;
      const subject = line.slice(sep + 1);
      const re = /task\/([A-Za-z0-9._-]+)/g;
      let m;
      while ((m = re.exec(subject)) !== null) {
        const taskId = m[1];
        if (!mergeFirstCommitMs.has(taskId)) mergeFirstCommitMs.set(taskId, t * 1e3);
      }
    }
  } catch (_) {
  }
  const cache = /* @__PURE__ */ new Map();
  return (taskId) => {
    if (cache.has(taskId)) return cache.get(taskId);
    let v = null;
    if (branchFirstCommitMs.has(taskId)) v = branchFirstCommitMs.get(taskId);
    else if (mergeFirstCommitMs.has(taskId)) v = mergeFirstCommitMs.get(taskId);
    cache.set(taskId, v);
    return v;
  };
}
function generateRunId(taskId) {
  const safe = String(taskId).replace(/[^A-Za-z0-9._-]/g, "-");
  return `fm-${safe}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}
function findFanInCommitSha(root, taskId) {
  const safe = String(taskId).replace(/[^A-Za-z0-9._-]/g, "");
  if (!safe) return null;
  const patterns = [`task/${safe}`, `fan-in ${safe}`];
  for (const pat of patterns) {
    try {
      const out = execFileSync2("git", ["-C", root, "log", "--all", "--merges", "--format=%H", "-1", "--grep", pat], {
        encoding: "utf8",
        timeout: 5e3,
        stdio: ["ignore", "pipe", "ignore"]
      });
      const line = out.trim();
      if (line) return line;
    } catch (_) {
    }
  }
  return null;
}
function findFanInCommit(root, { taskId, runId, ref = "HEAD" } = {}) {
  const patterns = [];
  if (runId) patterns.push(escapeRegExp(String(runId)));
  if (taskId) patterns.push(`merge: fan-in task/${taskId}`);
  for (const pat of patterns) {
    try {
      const out = execFileSync2("git", ["-C", root, "log", ref, "--format=%H", "--grep", pat, "-1"], {
        encoding: "utf8",
        timeout: 5e3,
        stdio: ["ignore", "pipe", "ignore"]
      });
      const sha = out.trim().split("\n")[0];
      if (sha) return sha;
    } catch (_) {
    }
  }
  return null;
}
function buildStartEvent({ taskId, runId, executionCwd, baseCommit = null, recordedAtMs = Date.now() }) {
  return {
    schemaVersion: SCHEMA_VERSION,
    runId,
    candidateId: String(taskId),
    taskId: String(taskId),
    stage: FAST_MODE_STAGE,
    attempt: 0,
    timing: { queuedAtMs: null, startedAtMs: recordedAtMs, endedAtMs: null },
    agentLabel: FAST_MODE_AGENT_LABEL,
    commandIdentity: "fast-mode-telemetry:task-start",
    executionCwd: executionCwd ?? process.cwd(),
    worktreePath: null,
    baseCommit,
    candidateCommit: null,
    outcome: null,
    waitReason: null,
    resourceClaim: null,
    observedWrites: [],
    isolationMode: null,
    dispatchMode: "serial",
    recordedAtMs,
    eventKind: "start"
  };
}
function buildEndEvent({ taskId, runId, outcome, executionCwd, baseCommit = null, recordedAtMs = Date.now(), reconcileReason = null, candidateCommit = null }) {
  return {
    schemaVersion: SCHEMA_VERSION,
    runId,
    candidateId: String(taskId),
    taskId: String(taskId),
    stage: FAST_MODE_STAGE,
    attempt: 0,
    timing: { queuedAtMs: null, startedAtMs: null, endedAtMs: recordedAtMs },
    agentLabel: FAST_MODE_AGENT_LABEL,
    commandIdentity: "fast-mode-telemetry:task-end",
    executionCwd: executionCwd ?? process.cwd(),
    worktreePath: null,
    baseCommit,
    candidateCommit,
    outcome,
    waitReason: null,
    resourceClaim: null,
    observedWrites: [],
    isolationMode: null,
    dispatchMode: "serial",
    recordedAtMs,
    eventKind: "end",
    reconcileReason,
    fanInCommitSha: candidateCommit
  };
}
function buildImplCompleteEvent({ taskId, runId, executionCwd, baseCommit = null, recordedAtMs = Date.now() }) {
  return {
    schemaVersion: SCHEMA_VERSION,
    runId,
    candidateId: String(taskId),
    taskId: String(taskId),
    stage: FAST_MODE_STAGE,
    attempt: 0,
    timing: { queuedAtMs: null, startedAtMs: null, endedAtMs: null },
    agentLabel: FAST_MODE_AGENT_LABEL,
    commandIdentity: "fast-mode-telemetry:impl-complete",
    executionCwd: executionCwd ?? process.cwd(),
    worktreePath: null,
    baseCommit,
    candidateCommit: null,
    outcome: null,
    waitReason: null,
    resourceClaim: null,
    observedWrites: [],
    isolationMode: null,
    dispatchMode: "serial",
    recordedAtMs,
    eventKind: IMPL_COMPLETE_EVENT_KIND
  };
}
var RUN_ID_SAFE_RE = /^[A-Za-z0-9._-]+$/;
function writeEvent(event, root) {
  const validation = validateEvent(event);
  if (!validation.ok) {
    throw new Error(`event failed A1a validation: ${validation.error}`);
  }
  const runId = validation.event.runId;
  if (typeof runId !== "string" || !RUN_ID_SAFE_RE.test(runId)) {
    throw new Error(`refusing to write event: runId "${runId}" is not filename-safe (must match ${RUN_ID_SAFE_RE})`);
  }
  const eventsDir = path9.join(root, ".workflow-events");
  fs8.mkdirSync(eventsDir, { recursive: true });
  const logPath = path9.join(eventsDir, `${runId}.jsonl`);
  fs8.appendFileSync(logPath, emitEvent(validation.event) + "\n", "utf8");
  return logPath;
}
function hasEndEvent(root, runId) {
  if (!runId || !RUN_ID_SAFE_RE.test(runId)) return false;
  const logPath = path9.join(root, ".workflow-events", `${runId}.jsonl`);
  if (!fs8.existsSync(logPath)) return false;
  for (const line of fs8.readFileSync(logPath, "utf8").split("\n")) {
    if (line.trim() === "") continue;
    let e;
    try {
      e = JSON.parse(line);
    } catch {
      continue;
    }
    if (e && (e.eventKind === "end" || e.timing && e.timing.endedAtMs != null)) return true;
  }
  return false;
}
function hasImplCompleteEvent(root, runId) {
  if (!runId || !RUN_ID_SAFE_RE.test(runId)) return false;
  const logPath = path9.join(root, ".workflow-events", `${runId}.jsonl`);
  if (!fs8.existsSync(logPath)) return false;
  for (const line of fs8.readFileSync(logPath, "utf8").split("\n")) {
    if (line.trim() === "") continue;
    let e;
    try {
      e = JSON.parse(line);
    } catch {
      continue;
    }
    if (e && e.eventKind === IMPL_COMPLETE_EVENT_KIND) return true;
  }
  return false;
}
var HALT_LOG_FILENAME = "halt-events.jsonl";
function writeHaltEvent(event, root) {
  if (!event || event.type !== "halt" || event.event !== "start" && event.event !== "end") {
    throw new Error(`refusing to write halt event: expected {type:"halt", event:"start"|"end"}, got ${JSON.stringify(event)}`);
  }
  if (typeof event.atMs !== "number" || !Number.isFinite(event.atMs)) {
    throw new Error(`refusing to write halt event: atMs must be a finite number, got ${event.atMs}`);
  }
  const eventsDir = path9.join(root, ".workflow-events");
  fs8.mkdirSync(eventsDir, { recursive: true });
  const logPath = path9.join(eventsDir, HALT_LOG_FILENAME);
  const line = JSON.stringify({ type: "halt", event: event.event, atMs: event.atMs, reason: event.reason ?? null });
  fs8.appendFileSync(logPath, line + "\n", "utf8");
  return logPath;
}
function readHaltEvents(root) {
  const logPath = path9.join(root, ".workflow-events", HALT_LOG_FILENAME);
  if (!fs8.existsSync(logPath)) return [];
  const out = [];
  for (const line of fs8.readFileSync(logPath, "utf8").split("\n")) {
    if (line.trim() === "") continue;
    let e;
    try {
      e = JSON.parse(line);
    } catch {
      continue;
    }
    if (e && e.type === "halt" && (e.event === "start" || e.event === "end") && typeof e.atMs === "number" && Number.isFinite(e.atMs)) {
      out.push(e);
    }
  }
  return out;
}
var RECONCILE_LOG_FILENAME = "reconcile-invocations.jsonl";
var RECONCILE_COMPLIANCE_WINDOW_MS = 30 * 60 * 1e3;
function writeReconcileInvocation(root, atMs = Date.now()) {
  if (typeof atMs !== "number" || !Number.isFinite(atMs)) {
    throw new Error(`refusing to write reconcile invocation: atMs must be a finite number, got ${atMs}`);
  }
  const eventsDir = path9.join(root, ".workflow-events");
  fs8.mkdirSync(eventsDir, { recursive: true });
  const logPath = path9.join(eventsDir, RECONCILE_LOG_FILENAME);
  fs8.appendFileSync(logPath, JSON.stringify({ type: "reconcile", event: "invoke", atMs }) + "\n", "utf8");
  return logPath;
}
function readReconcileInvocations(root) {
  const logPath = path9.join(root, ".workflow-events", RECONCILE_LOG_FILENAME);
  if (!fs8.existsSync(logPath)) return [];
  const out = [];
  for (const line of fs8.readFileSync(logPath, "utf8").split("\n")) {
    if (line.trim() === "") continue;
    let e;
    try {
      e = JSON.parse(line);
    } catch {
      continue;
    }
    if (e && e.type === "reconcile" && e.event === "invoke" && typeof e.atMs === "number" && Number.isFinite(e.atMs)) {
      out.push(e);
    }
  }
  return out;
}
function lastReconcileAtMs(root) {
  const invocations = readReconcileInvocations(root);
  if (invocations.length === 0) return null;
  return invocations[invocations.length - 1].atMs;
}
async function* readAllEvents(root) {
  const eventsDir = path9.join(root, ".workflow-events");
  if (!fs8.existsSync(eventsDir)) return;
  const files = fs8.readdirSync(eventsDir).filter((f) => f.endsWith(".jsonl") && f !== HALT_LOG_FILENAME && f !== RECONCILE_LOG_FILENAME).sort();
  for (const file of files) {
    for await (const result of parseEventStream(path9.join(eventsDir, file))) {
      if (result.ok) yield result.event;
    }
  }
}
function isImplComplete(e) {
  if (!e || !e.timing) return false;
  return e.eventKind === IMPL_COMPLETE_EVENT_KIND;
}
function computeHaltedMs(haltEvents, windowStartMs, windowEndMs) {
  if (windowStartMs == null || windowEndMs == null) return { haltedMs: 0, halted: [] };
  const starts = [];
  const closed = [];
  for (const e of haltEvents ?? []) {
    if (e.event === "start") {
      starts.push(e.atMs);
    } else if (e.event === "end" && starts.length > 0) {
      closed.push({ startMs: starts.pop(), endMs: e.atMs });
    }
  }
  let haltedMs = 0;
  const halted = [];
  for (const iv of closed) {
    const s = Math.max(iv.startMs, windowStartMs);
    const en = Math.min(iv.endMs, windowEndMs);
    if (en > s) {
      haltedMs += en - s;
      halted.push({ startMs: s, endMs: en });
    }
  }
  halted.sort((a, b) => a.startMs - b.startMs);
  return { haltedMs, halted };
}
function aggregate(events, { sinceMs = null, nowMs = null, haltEvents = null, firstKnownCommitMsByTask = null } = {}) {
  const fastEvents = events.filter((e) => e && e.stage === FAST_MODE_STAGE);
  const blockedEvents = fastEvents.filter((e) => e.eventKind === "blocked");
  const taskEvents = fastEvents.filter((e) => e.eventKind !== "blocked");
  const byRun = /* @__PURE__ */ new Map();
  for (const e of taskEvents) {
    if (!byRun.has(e.runId)) {
      byRun.set(e.runId, { runId: e.runId, taskId: e.taskId, start: null, implComplete: null, ends: [] });
    }
    const rec = byRun.get(e.runId);
    if (isImplComplete(e)) {
      if (!rec.implComplete) rec.implComplete = e;
    } else if (isStartLike2(e)) {
      if (!rec.start) rec.start = e;
    } else if (isEndLike2(e)) {
      rec.ends.push(e);
    }
  }
  const tasks = [];
  const orphaned = [];
  const inProgress = [];
  const implementing = [];
  const awaitingLand = [];
  const deferred = [];
  const reconciled = [];
  const unreliable = [];
  let earliestStartMs = null;
  let latestEndMs = null;
  for (const rec of byRun.values()) {
    const end = rec.ends.length ? rec.ends[rec.ends.length - 1] : null;
    const reconcileReason = end?.reconcileReason ?? null;
    const startedAtMs = rec.start?.timing?.startedAtMs ?? null;
    const firstCommitMs = firstKnownCommitMsByTask ? firstKnownCommitMsByTask(rec.taskId) : null;
    const startedAtMsUnreliable = firstCommitMs != null && startedAtMs != null && startedAtMs > firstCommitMs;
    const isDeferredClose = rec.start && end && end.outcome === "deferred";
    if (startedAtMs != null && !reconcileReason && !startedAtMsUnreliable && !isDeferredClose) {
      earliestStartMs = earliestStartMs == null ? startedAtMs : Math.min(earliestStartMs, startedAtMs);
    }
    if (rec.start && end) {
      if (sinceMs != null && end.timing.endedAtMs < sinceMs) continue;
      const raw = startedAtMs != null ? (end.timing.endedAtMs - startedAtMs) / 6e4 : 0;
      const minutes2 = raw > 0 ? raw : 0;
      if (end.timing.endedAtMs != null && !reconcileReason && !startedAtMsUnreliable && !isDeferredClose) {
        latestEndMs = latestEndMs == null ? end.timing.endedAtMs : Math.max(latestEndMs, end.timing.endedAtMs);
      }
      if (reconcileReason != null) {
        reconciled.push({ taskId: rec.taskId, runId: rec.runId, minutes: minutes2, outcome: end.outcome, reconcileReason, startedAtMsUnreliable });
      } else if (end.outcome === "deferred") {
        deferred.push({ taskId: rec.taskId, runId: rec.runId, minutes: minutes2, outcome: "deferred", startedAtMs });
      } else if (startedAtMsUnreliable) {
        unreliable.push({ taskId: rec.taskId, runId: rec.runId, minutes: minutes2, outcome: end.outcome, startedAtMsUnreliable: true, startedAtMs });
      } else {
        tasks.push({ taskId: rec.taskId, runId: rec.runId, minutes: minutes2, outcome: end.outcome, fanInCommit: end.candidateCommit ?? null });
      }
    } else if (end && !rec.start) {
      if (sinceMs != null && end.recordedAtMs < sinceMs) continue;
      orphaned.push({ taskId: rec.taskId, runId: rec.runId, outcome: end.outcome });
    } else if (rec.start && !end) {
      if (sinceMs != null && rec.start.recordedAtMs < sinceMs) continue;
      inProgress.push({ taskId: rec.taskId, runId: rec.runId, startedAtMs, startedAtMsUnreliable });
      if (rec.implComplete) {
        awaitingLand.push({ taskId: rec.taskId, runId: rec.runId, startedAtMs, implCompletedAtMs: rec.implComplete.recordedAtMs ?? null });
      } else {
        implementing.push({ taskId: rec.taskId, runId: rec.runId, startedAtMs });
      }
    }
  }
  tasks.sort((a, b) => a.taskId.localeCompare(b.taskId));
  orphaned.sort((a, b) => a.taskId.localeCompare(b.taskId) || a.runId.localeCompare(b.runId));
  inProgress.sort((a, b) => a.taskId.localeCompare(b.taskId) || a.runId.localeCompare(b.runId));
  implementing.sort((a, b) => a.taskId.localeCompare(b.taskId) || a.runId.localeCompare(b.runId));
  awaitingLand.sort((a, b) => a.taskId.localeCompare(b.taskId) || a.runId.localeCompare(b.runId));
  deferred.sort((a, b) => a.taskId.localeCompare(b.taskId) || a.runId.localeCompare(b.runId));
  reconciled.sort((a, b) => a.taskId.localeCompare(b.taskId) || a.runId.localeCompare(b.runId));
  unreliable.sort((a, b) => a.taskId.localeCompare(b.taskId) || a.runId.localeCompare(b.runId));
  const minutes = tasks.map((t) => t.minutes);
  const totalMinutes = minutes.reduce((s, m) => s + m, 0);
  const count = minutes.length;
  const meanMinutes = count ? totalMinutes / count : 0;
  const medianMinutes = count ? median(minutes) ?? 0 : 0;
  const serialEquivalentPerHour = totalMinutes > 0 ? count * 60 / totalMinutes : 0;
  const windowStartMs = sinceMs != null ? sinceMs : earliestStartMs;
  let windowEndMs = null;
  if (windowStartMs != null) {
    windowEndMs = latestEndMs != null ? Math.max(latestEndMs, nowMs ?? 0) : nowMs ?? null;
  }
  if (windowEndMs != null && windowEndMs < windowStartMs) {
    windowEndMs = windowStartMs;
  }
  const elapsedMs = windowStartMs != null && windowEndMs != null ? windowEndMs - windowStartMs : 0;
  const haltRes = computeHaltedMs(haltEvents, windowStartMs, windowEndMs);
  const haltedHours = haltRes.haltedMs / 36e5;
  let windowHours = 0;
  if (windowStartMs != null && windowEndMs != null) {
    windowHours = Math.max(0, elapsedMs / 36e5 - haltedHours);
  }
  const tasksPerHour = windowHours > 0 ? count / windowHours : 0;
  const blocked = [];
  for (const e of blockedEvents) {
    const sinceMsE = e.timing?.startedAtMs ?? null;
    const clearedAtMs = e.timing?.endedAtMs ?? e.recordedAtMs ?? null;
    const durationMs = sinceMsE != null && clearedAtMs != null ? Math.max(0, clearedAtMs - sinceMsE) : 0;
    if (sinceMs != null && (clearedAtMs ?? sinceMsE) < sinceMs) continue;
    blocked.push({
      taskId: e.taskId,
      reason: e.blockedReason ?? null,
      sinceMs: sinceMsE,
      clearedAtMs,
      durationMs
    });
  }
  blocked.sort((a, b) => a.taskId.localeCompare(b.taskId) || (a.sinceMs ?? 0) - (b.sinceMs ?? 0));
  const totalBlockedMs = blocked.reduce((s, b) => s + b.durationMs, 0);
  const longestBlockedMs = blocked.length ? Math.max(...blocked.map((b) => b.durationMs)) : 0;
  return {
    tasks,
    orphaned,
    inProgress,
    implementing,
    awaitingLand,
    deferred,
    meanMinutes,
    medianMinutes,
    tasksPerHour,
    serialEquivalentPerHour,
    windowStart: windowStartMs != null ? new Date(windowStartMs).toISOString() : null,
    windowEnd: windowEndMs != null ? new Date(windowEndMs).toISOString() : null,
    windowHours,
    haltedHours,
    halted: haltRes.halted,
    blocked,
    totalBlockedMs,
    longestBlockedMs,
    reconciled,
    unreliable
  };
}
function reconcileInFlight(inProgress, { executorGone, firstKnownCommitMs = null } = {}) {
  const closed = [];
  const kept = [];
  for (const rec of inProgress ?? []) {
    const firstCommit = firstKnownCommitMs ? firstKnownCommitMs(rec.taskId) : null;
    const startedAtMsUnreliable = firstCommit != null && typeof rec.startedAtMs === "number" && rec.startedAtMs > firstCommit;
    const verdict = executorGone ? executorGone(rec) : { gone: false, reason: "no-executor-probe" };
    const base = { taskId: rec.taskId, runId: rec.runId, startedAtMs: rec.startedAtMs, startedAtMsUnreliable };
    if (verdict.gone) {
      closed.push({ ...base, outcome: "abandoned", reconcileReason: verdict.reason ?? "executor-gone" });
    } else {
      kept.push({ ...base, keepReason: verdict.reason ?? null });
    }
  }
  closed.sort((a, b) => a.taskId.localeCompare(b.taskId) || a.runId.localeCompare(b.runId));
  kept.sort((a, b) => a.taskId.localeCompare(b.taskId) || a.runId.localeCompare(b.runId));
  return { closed, kept };
}
function makeDefaultExecutorGone(root) {
  return (rec) => {
    if (processAlive(rec.runId)) return { gone: false, reason: "process-alive" };
    if (subagentTranscriptAlive(root, rec.taskId)) return { gone: false, reason: "subagent-transcript-alive" };
    if (isBranchMerged(root, rec.taskId)) return { gone: true, reason: "branch-merged" };
    return { gone: true, reason: "no-observable-executor" };
  };
}
function detectClosedButLive(completed, { executorPresent } = {}) {
  const out = [];
  for (const rec of completed ?? []) {
    if (!rec || !rec.taskId) continue;
    const verdict = executorPresent ? executorPresent(rec) : { present: false, reason: "no-executor-present-probe" };
    if (verdict.present) {
      out.push({ taskId: rec.taskId, runId: rec.runId ?? null, reason: verdict.reason ?? "executor-present" });
    }
  }
  out.sort((a, b) => a.taskId.localeCompare(b.taskId) || (a.runId ?? "").localeCompare(b.runId ?? ""));
  return out;
}
function makeDefaultExecutorPresent(root) {
  const openTaskIds = /* @__PURE__ */ new Set();
  try {
    const taskIdSet = new Set(listTaskIds(root));
    for (const wt of listWorktrees(root)) {
      const id = taskIdFromWorktree(wt, taskIdSet);
      if (id) openTaskIds.add(id);
    }
  } catch (_) {
  }
  const procCmdlines = snapshotProcCmdlines();
  return (rec) => {
    if (rec.taskId && openTaskIds.has(rec.taskId)) return { present: true, reason: "worktree-present" };
    if (rec.runId && processAliveInCmdlines(procCmdlines, rec.runId)) return { present: true, reason: "process-alive" };
    return { present: false, reason: "no-present-signal" };
  };
}
var SUBAGENT_CMDLINE_RE = /general-purpose|Explore|Plan/;
var TELEMETRY_SELF_CMDLINE_MARKERS = ["fast-mode-telemetry.ts", "--slots", "--slot-status"];
function countNonTaskSubagents(cmdlines) {
  let n = 0;
  for (const cmd of cmdlines ?? []) {
    if (typeof cmd !== "string" || cmd === "") continue;
    if (cmd.includes("pgrep") || cmd.includes("bash -c")) continue;
    if (TELEMETRY_SELF_CMDLINE_MARKERS.some((m) => cmd.includes(m))) continue;
    if (SUBAGENT_CMDLINE_RE.test(cmd)) n++;
  }
  return n;
}
function scanNonTaskSubagents() {
  const cmdlines = [];
  try {
    const procs = fs8.readdirSync("/proc").filter((d) => /^\d+$/.test(d));
    for (const pid of procs) {
      try {
        const cmd = fs8.readFileSync(`/proc/${pid}/cmdline`, "utf8").replace(/\0/g, " ");
        cmdlines.push(cmd);
      } catch (_) {
      }
    }
  } catch (_) {
  }
  return countNonTaskSubagents(cmdlines);
}
function readSubagentsInFlight() {
  const envVal = process.env.QUAY_TELEMETRY_SUBAGENTS;
  if (envVal !== void 0 && envVal !== "") {
    const n = Number(envVal);
    if (Number.isFinite(n) && n >= 0) return Math.floor(n);
  }
  return scanNonTaskSubagents();
}
var SLOT_STATUS_CAP_DEFAULT = 3;
function computeReconcileCompliance(staleBrackets, lastReconcileAtMs2, nowMs = Date.now()) {
  const stale = Number.isFinite(staleBrackets) && staleBrackets > 0 ? staleBrackets : 0;
  const now = Number.isFinite(nowMs) ? nowMs : Date.now();
  if (stale === 0) {
    return { compliant: true, reason: "no-stale-brackets" };
  }
  if (lastReconcileAtMs2 == null) {
    return { compliant: false, reason: "stale-but-no-reconcile-invocation" };
  }
  if (now - lastReconcileAtMs2 <= RECONCILE_COMPLIANCE_WINDOW_MS) {
    return { compliant: true, reason: "reconcile-invoked-recently" };
  }
  return { compliant: false, reason: "stale-and-last-reconcile-stale" };
}
function analyzeSlotStatus(inProgress, { cap = SLOT_STATUS_CAP_DEFAULT, executorGone, completed = [], executorPresent, firstKnownCommitMs = null, subagentsInFlight = 0, worktreeLeaks = [], lastReconcileAtMs: lastReconcileAtMs2 = null, nowMs = Date.now() } = {}) {
  const { closed, kept } = reconcileInFlight(inProgress ?? [], { executorGone, firstKnownCommitMs });
  const realInFlight = kept.length;
  const closedButLive = detectClosedButLive(completed, { executorPresent });
  const nonTaskSubagents = Number.isFinite(subagentsInFlight) && subagentsInFlight > 0 ? Math.floor(subagentsInFlight) : 0;
  const realConcurrency = realInFlight + nonTaskSubagents;
  const occupiedSlots = realConcurrency + closedButLive.length;
  const slotsFree = Math.max(0, cap - occupiedSlots);
  const leaks = Array.isArray(worktreeLeaks) ? worktreeLeaks : [];
  const worktreeLeakCompliant = !(occupiedSlots > cap && leaks.length > 0);
  const reconcile = computeReconcileCompliance(closed.length, lastReconcileAtMs2, nowMs);
  return {
    cap,
    in_progress_total: (inProgress ?? []).length,
    stale_brackets: closed.length,
    real_in_flight: realInFlight,
    subagents_in_flight: nonTaskSubagents,
    real_concurrency: realConcurrency,
    closed_but_live_agents: closedButLive,
    worktree_leaks: leaks,
    worktree_leaks_count: leaks.length,
    worktree_leak_compliant: worktreeLeakCompliant,
    occupied_slots: occupiedSlots,
    slots_free: slotsFree,
    slot_state: slotsFree > 0 ? "free" : "full",
    brackets_reflect_subagents: (inProgress ?? []).length === realInFlight,
    closed_brackets_reflect_processes: closedButLive.length === 0,
    last_reconcile_at_ms: lastReconcileAtMs2,
    reconcile_compliant: reconcile.compliant,
    reconcile_compliant_reason: reconcile.reason,
    closed,
    kept
  };
}
function printHumanSlotStatus(slot) {
  console.log(`slot status (generated ${(/* @__PURE__ */ new Date()).toISOString()})`);
  console.log(`  cap: ${slot.cap}`);
  console.log(`  in-progress brackets (raw --report inProgress): ${slot.in_progress_total}`);
  console.log(`  stale brackets (reconcile would close, executor observably gone): ${slot.stale_brackets}`);
  console.log(`  real in-flight (open-bracket executor still present): ${slot.real_in_flight}`);
  console.log(`  non-task subagents in-flight (no bracket \u2014 investigation subagents, Contract pgrep): ${slot.subagents_in_flight}`);
  console.log(`  real concurrency (real in-flight + non-task subagents): ${slot.real_concurrency}`);
  console.log(`  closed-bracket-but-live agents (bracket closed, executor still present): ${slot.closed_but_live_agents.length}`);
  for (const c of slot.closed_but_live_agents) {
    console.log(`    ${c.taskId} (${c.reason})`);
  }
  console.log(`  occupied slots (real concurrency + closed-but-live): ${slot.occupied_slots}`);
  console.log(`  slots free: ${slot.slots_free} (slot_state ${slot.slot_state})`);
  console.log(`  worktree leaks (branch merged, worktree still present): ${slot.worktree_leaks_count}`);
  for (const l of slot.worktree_leaks) {
    console.log(`    ${l.taskId} (${l.path})`);
  }
  console.log(`  worktree-leak compliance (occupied>cap AND leaks \u21D2 NON-COMPLIANT): ${slot.worktree_leak_compliant ? "COMPLIANT" : "NON-COMPLIANT"}`);
  console.log(`  brackets reflect subagents: ${slot.brackets_reflect_subagents ? "YES" : "NO (stale brackets or missing --task-end)"}`);
  console.log(`  reconcile compliant: ${slot.reconcile_compliant ? "YES" : `NO \u2014 ${slot.reconcile_compliant_reason}`}`);
  if (!slot.reconcile_compliant) {
    console.log(`    stale_brackets > 0 but no --reconcile invocation recorded in the last window; run '--reconcile' to close them (gap-reconcile-step-skipped-no-compliance-product)`);
  }
  if (slot.closed_but_live_agents.length > 0) {
    console.log(`  closed brackets reflect processes: NO \u2014 ${slot.closed_but_live_agents.length} closed-bracket agent(s) still present (bracket-close \u2260 agent-exit); their slots are NOT free`);
  }
  if (!slot.brackets_reflect_subagents) {
    console.log(`  run '--reconcile' to close the ${slot.stale_brackets} stale bracket(s); if a real in-flight task has NO bracket, its --task-start was never called (AC4)`);
  }
}
function writeAggregateReport(report, root, dateStr = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10)) {
  const dir = path9.join(root, "milestones", "fast-mode-telemetry");
  fs8.mkdirSync(dir, { recursive: true });
  const file = path9.join(dir, `${dateStr}.json`);
  fs8.writeFileSync(file, JSON.stringify(report, null, 2) + "\n", "utf8");
  return file;
}
function printHumanReport(report, aggFile) {
  console.log(`fast-mode telemetry report (generated ${report.generatedAt})`);
  if (report.since) console.log(`since: ${report.since}`);
  console.log(`completed tasks: ${report.tasks.length}`);
  for (const t of report.tasks) {
    const fanPart = t.fanInCommit ? `  ${String(t.fanInCommit).slice(0, 12)}` : "";
    console.log(`  ${String(t.taskId).padEnd(40)} ${t.minutes.toFixed(1).padStart(8)}m  ${t.outcome ?? "null"}${fanPart}`);
  }
  console.log(`mean minutes/task: ${report.meanMinutes.toFixed(2)}`);
  console.log(`median minutes/task: ${report.medianMinutes.toFixed(2)}`);
  console.log(`tasks per hour (throughput, count/window-hours): ${report.tasksPerHour.toFixed(2)}`);
  console.log(`serial-equivalent per hour (60/mean; NOT throughput, unrelated to concurrency): ${report.serialEquivalentPerHour.toFixed(2)}`);
  console.log(`window: ${report.windowStart ?? "null"} \u2192 ${report.windowEnd ?? "null"} (${report.windowHours.toFixed(2)}h)`);
  console.log(`halted time (subtracted from window, AC2): ${(report.haltedHours ?? 0).toFixed(2)}h`);
  if (report.orphaned.length) {
    console.log(`orphaned (end without start): ${report.orphaned.length}`);
    for (const o of report.orphaned) console.log(`  ${o.taskId} (runId ${o.runId}, outcome ${o.outcome})`);
  }
  if (report.inProgress.length) {
    console.log(`in-progress (start without end): ${report.inProgress.length}`);
    for (const p of report.inProgress) {
      const unrel = p.startedAtMsUnreliable ? " [startedAtMs-unreliable]" : "";
      console.log(`  ${p.taskId} (runId ${p.runId})${unrel}`);
    }
  }
  console.log(`real in-flight (reconcile-aware, executor present): ${report.realInFlight ?? report.inProgress.length} of ${report.inProgress.length} brackets`);
  if ((report.closedButLive ?? []).length) {
    console.log(`closed-bracket-but-live agents (bracket closed, executor still present): ${report.closedButLive.length}`);
    for (const c of report.closedButLive) console.log(`  ${c.taskId} (runId ${c.runId ?? "?"}, ${c.reason})`);
  }
  if (typeof report.occupiedSlots === "number") {
    console.log(`occupied slots (real in-flight + closed-but-live): ${report.occupiedSlots}`);
  }
  if ((report.reconciled ?? []).length) {
    console.log(`reconciled (phantom, executor observably gone): ${report.reconciled.length}`);
    for (const r of report.reconciled) console.log(`  ${r.taskId} (runId ${r.runId}, ${r.reconcileReason})`);
  }
  if ((report.unreliable ?? []).length) {
    console.log(`unreliable (startedAtMs-unreliable, excluded from throughput): ${report.unreliable.length}`);
    for (const u of report.unreliable) console.log(`  ${u.taskId} (runId ${u.runId})`);
  }
  if ((report.deferred ?? []).length) {
    console.log(`deferred (bracket closed on defer, excluded from OVER90 + throughput): ${report.deferred.length}`);
    for (const d of report.deferred) {
      console.log(`  ${d.taskId} (runId ${d.runId}, bracket open ${d.minutes.toFixed(1)}m before defer-close)`);
    }
  }
  if ((report.blocked ?? []).length) {
    console.log(`blocked-wait periods: ${report.blocked.length}`);
    for (const b of report.blocked) {
      console.log(`  ${String(b.taskId).padEnd(40)} ${b.reason ?? "null"} ${(b.durationMs / 6e4).toFixed(1).padStart(8)}m`);
    }
  }
  console.log(`cumulative blocked (dead) time: ${((report.totalBlockedMs ?? 0) / 6e4).toFixed(2)} min`);
  console.log(`longest single blocked wait: ${((report.longestBlockedMs ?? 0) / 6e4).toFixed(2)} min`);
  if (aggFile) console.log(`aggregate snapshot written: ${aggFile}`);
}
var usage2 = `fast-mode-telemetry.ts \u2014 fast-mode (direct) execution metering (gap-fast-mode-no-telemetry)

Usage:
  node --experimental-strip-types fast-mode-telemetry.ts --task-start --taskId <id> [--root <dir>]
  node --experimental-strip-types fast-mode-telemetry.ts --task-end --taskId <id> --runId <r> --outcome <done|needs-human|abandoned|deferred> [--fanInCommit <sha>] [--root <dir>]  (--fanInCommit overrides the auto-looked-up fan-in commit sha)
  node --experimental-strip-types fast-mode-telemetry.ts --impl-complete --taskId <id> [--runId <r>] [--root <dir>]  (the third lifecycle event: impl done, awaiting land; --runId optional \u2014 auto-resolved from the open bracket when omitted)
  node --experimental-strip-types fast-mode-telemetry.ts --run-id-for --taskId <id> [--root <dir>]     (PURE READ \u2014 the open bracket's runId for the A6 fan-in merge message)
  node --experimental-strip-types fast-mode-telemetry.ts --halt-start [--atMs <iso>] [--reason <str>] [--root <dir>]   (record a .halt placement)
  node --experimental-strip-types fast-mode-telemetry.ts --halt-end   [--atMs <iso>] [--root <dir>]                    (record a .halt removal)
  node --experimental-strip-types fast-mode-telemetry.ts --report [--since <iso>] [--json] [--root <dir>]   (PURE READ \u2014 never writes)
  node --experimental-strip-types fast-mode-telemetry.ts --slot-status [--cap <n>] [--json] [--root <dir>] (PURE READ \u2014 slot view: real in-flight + non-task subagents vs stale brackets vs closed-but-live agents vs slots free; carries reconcile_compliant)
  node --experimental-strip-types fast-mode-telemetry.ts --report [--since <iso>] [--json] [--root <dir>]   (PURE READ \u2014 never writes; carries reconcilable/realInFlight/closedButLive/occupiedSlots)
  node --experimental-strip-types fast-mode-telemetry.ts --snapshot [--since <iso>] [--json] [--root <dir>] (writes the committed aggregate)
  node --experimental-strip-types fast-mode-telemetry.ts --slots [--cap N] [--json] [--root <dir>]          (PURE READ slot visibility: brackets vs real in-flight + non-task subagents vs closed-but-live; carries reconcileCompliant)
  node --experimental-strip-types fast-mode-telemetry.ts --reconcile [--json] [--root <dir>]  (close in-flight records whose executor is observably gone \u2014 WRITES an end event per close + records the invocation timestamp)`;
async function loadAndAggregate(root, sinceArg) {
  let sinceMs = null;
  if (sinceArg) {
    sinceMs = Date.parse(sinceArg);
    if (Number.isNaN(sinceMs)) throw new Error(`invalid --since "${sinceArg}" (expected an ISO timestamp)`);
  }
  const events = [];
  for await (const e of readAllEvents(root)) events.push(e);
  const haltEvents = readHaltEvents(root);
  const firstKnownCommitMsByTask = makeFirstKnownCommitMsByTask(root);
  const report = aggregate(events, { sinceMs, nowMs: Date.now(), haltEvents, firstKnownCommitMsByTask });
  let reconcilable = [];
  let realInFlight = report.inProgress.length;
  try {
    const { closed } = reconcileInFlight(report.inProgress, {
      executorGone: makeDefaultExecutorGone(root),
      firstKnownCommitMs: (taskId) => firstKnownCommitMsByTask(taskId)
    });
    reconcilable = closed;
    realInFlight = report.inProgress.length - closed.length;
  } catch (_) {
    reconcilable = [];
    realInFlight = report.inProgress.length;
  }
  let closedButLive = [];
  try {
    const completed = [
      ...report.tasks ?? [],
      ...report.reconciled ?? [],
      ...report.unreliable ?? []
    ];
    closedButLive = detectClosedButLive(completed, { executorPresent: makeDefaultExecutorPresent(root) });
  } catch (_) {
    closedButLive = [];
  }
  return {
    report: {
      generatedAt: (/* @__PURE__ */ new Date()).toISOString(),
      since: sinceArg ?? null,
      ...report,
      reconcilable,
      realInFlight,
      closedButLive,
      occupiedSlots: realInFlight + closedButLive.length
    }
  };
}
async function loadSlotsFast(root) {
  const events = [];
  for await (const e of readAllEvents(root)) events.push(e);
  const haltEvents = readHaltEvents(root);
  const report = aggregate(events, { nowMs: Date.now(), haltEvents, firstKnownCommitMsByTask: null });
  let reconcilable = [];
  let realInFlight = report.inProgress.length;
  try {
    const { closed } = reconcileInFlight(report.inProgress, {
      executorGone: makeDefaultExecutorGone(root),
      firstKnownCommitMs: () => null
    });
    reconcilable = closed;
    realInFlight = report.inProgress.length - closed.length;
  } catch (_) {
    reconcilable = [];
    realInFlight = report.inProgress.length;
  }
  return {
    report: {
      generatedAt: (/* @__PURE__ */ new Date()).toISOString(),
      since: null,
      ...report,
      reconcilable,
      realInFlight,
      closedButLive: [],
      occupiedSlots: realInFlight
    }
  };
}
async function main3(argv) {
  const args = argv.slice(2);
  const rootArg = flagValue(args, "--root");
  const root = rootArg ?? repoRoot();
  if (args.includes("--task-start")) {
    const taskId = flagValue(args, "--taskId");
    if (!taskId) {
      console.error("fast-mode-telemetry: --task-start requires --taskId <id>");
      return 1;
    }
    const runId = generateRunId(taskId);
    const event = buildStartEvent({
      taskId,
      runId,
      executionCwd: process.cwd(),
      baseCommit: getBaseCommit(root),
      recordedAtMs: Date.now()
    });
    try {
      writeEvent(event, root);
    } catch (e) {
      console.error(`fast-mode-telemetry: ${e.message}`);
      return 1;
    }
    console.log(runId);
    return 0;
  }
  if (args.includes("--task-end")) {
    const taskId = flagValue(args, "--taskId");
    const runId = flagValue(args, "--runId");
    const outcome = flagValue(args, "--outcome");
    if (!taskId || !runId || !outcome) {
      console.error("fast-mode-telemetry: --task-end requires --taskId <id> --runId <r> --outcome <done|needs-human|abandoned|deferred>");
      return 1;
    }
    if (!VALID_OUTCOMES.includes(outcome)) {
      console.error(`fast-mode-telemetry: invalid outcome "${outcome}"; must be one of: ${VALID_OUTCOMES.join(", ")}`);
      return 1;
    }
    if (hasEndEvent(root, runId)) {
      console.log(`fast-mode-telemetry: --task-end idempotent \u2014 runId ${runId} already closed; no second end written (outcome ${outcome} ignored)`);
      return 0;
    }
    let fanInCommit = flagValue(args, "--fanInCommit") ?? null;
    if (fanInCommit == null) {
      fanInCommit = findFanInCommit(root, { taskId, runId }) ?? findFanInCommitSha(root, taskId);
    }
    const event = buildEndEvent({
      taskId,
      runId,
      outcome,
      executionCwd: process.cwd(),
      baseCommit: getBaseCommit(root),
      recordedAtMs: Date.now(),
      candidateCommit: fanInCommit
    });
    try {
      writeEvent(event, root);
    } catch (e) {
      console.error(`fast-mode-telemetry: ${e.message}`);
      return 1;
    }
    console.log(`fast-mode-telemetry: end event written for ${taskId} (runId ${runId}, outcome ${outcome}${fanInCommit ? `, fanInCommit ${fanInCommit}` : ""})`);
    return 0;
  }
  if (args.includes("--impl-complete")) {
    const taskId = flagValue(args, "--taskId");
    if (!taskId) {
      console.error("fast-mode-telemetry: --impl-complete requires --taskId <id>");
      return 1;
    }
    let runId = flagValue(args, "--runId");
    if (!runId) {
      const events = [];
      for await (const e of readAllEvents(root)) events.push(e);
      const report = aggregate(events, {});
      const open = report.inProgress.find((p) => p.taskId === taskId);
      runId = open && open.runId ? open.runId : "";
      if (!runId) {
        console.error(`fast-mode-telemetry: --impl-complete could not resolve an open runId for task ${taskId} (no --task-start bracket?); nothing written`);
        return 1;
      }
    }
    if (hasImplCompleteEvent(root, runId)) {
      console.log(`fast-mode-telemetry: --impl-complete idempotent \u2014 runId ${runId} already marked impl-complete; no second event written`);
      return 0;
    }
    const event = buildImplCompleteEvent({
      taskId,
      runId,
      executionCwd: process.cwd(),
      baseCommit: getBaseCommit(root),
      recordedAtMs: Date.now()
    });
    try {
      writeEvent(event, root);
    } catch (e) {
      console.error(`fast-mode-telemetry: ${e.message}`);
      return 1;
    }
    console.log(`fast-mode-telemetry: impl-complete event written for ${taskId} (runId ${runId})`);
    return 0;
  }
  if (args.includes("--run-id-for")) {
    const taskId = flagValue(args, "--taskId");
    if (!taskId) {
      console.error("fast-mode-telemetry: --run-id-for requires --taskId <id>");
      return 1;
    }
    const events = [];
    for await (const e of readAllEvents(root)) events.push(e);
    const report = aggregate(events, {});
    const open = report.inProgress.find((p) => p.taskId === taskId);
    console.log(open && open.runId ? open.runId : "");
    return 0;
  }
  if (args.includes("--halt-start")) {
    const atMsArg = flagValue(args, "--atMs");
    const reason = flagValue(args, "--reason");
    let atMs = Date.now();
    if (atMsArg !== void 0) {
      atMs = Date.parse(atMsArg);
      if (Number.isNaN(atMs)) {
        console.error(`fast-mode-telemetry: invalid --atMs "${atMsArg}" (expected an ISO timestamp)`);
        return 1;
      }
    }
    try {
      writeHaltEvent({ type: "halt", event: "start", atMs, reason: reason ?? null }, root);
    } catch (e) {
      console.error(`fast-mode-telemetry: ${e.message}`);
      return 1;
    }
    console.log(`fast-mode-telemetry: halt start recorded at ${new Date(atMs).toISOString()}`);
    return 0;
  }
  if (args.includes("--halt-end")) {
    const atMsArg = flagValue(args, "--atMs");
    let atMs = Date.now();
    if (atMsArg !== void 0) {
      atMs = Date.parse(atMsArg);
      if (Number.isNaN(atMs)) {
        console.error(`fast-mode-telemetry: invalid --atMs "${atMsArg}" (expected an ISO timestamp)`);
        return 1;
      }
    }
    try {
      writeHaltEvent({ type: "halt", event: "end", atMs }, root);
    } catch (e) {
      console.error(`fast-mode-telemetry: ${e.message}`);
      return 1;
    }
    console.log(`fast-mode-telemetry: halt end recorded at ${new Date(atMs).toISOString()}`);
    return 0;
  }
  if (args.includes("--report")) {
    const sinceArg = flagValue(args, "--since");
    let reportWithMeta;
    try {
      ({ report: reportWithMeta } = await loadAndAggregate(root, sinceArg));
    } catch (e) {
      console.error(`fast-mode-telemetry: ${e.message}`);
      return 1;
    }
    if (args.includes("--json")) {
      console.log(JSON.stringify(reportWithMeta, null, 2));
    } else {
      printHumanReport(reportWithMeta, null);
    }
    return 0;
  }
  if (args.includes("--slot-status")) {
    const capArg = flagValue(args, "--cap");
    const cap = capArg !== void 0 ? Number(capArg) : SLOT_STATUS_CAP_DEFAULT;
    if (capArg !== void 0 && (!Number.isFinite(cap) || cap < 0)) {
      console.error(`fast-mode-telemetry: invalid --cap "${capArg}" (expected a non-negative integer)`);
      return 1;
    }
    let reportWithMeta;
    try {
      ({ report: reportWithMeta } = await loadAndAggregate(root, null));
    } catch (e) {
      console.error(`fast-mode-telemetry: ${e.message}`);
      return 1;
    }
    const firstKnownCommitMsByTask = makeFirstKnownCommitMsByTask(root);
    const worktreeLeaks = detectWorktreeLeaks(listWorktrees(root), {
      isMerged: (taskId) => isBranchMerged(root, taskId),
      isQuayWorktree: (wtPath) => isQuayWorktreePath(wtPath, root)
    });
    const slot = analyzeSlotStatus(reportWithMeta.inProgress, {
      cap,
      executorGone: makeDefaultExecutorGone(root),
      completed: [
        ...reportWithMeta.tasks ?? [],
        ...reportWithMeta.reconciled ?? [],
        ...reportWithMeta.unreliable ?? []
      ],
      executorPresent: makeDefaultExecutorPresent(root),
      firstKnownCommitMs: (taskId) => firstKnownCommitMsByTask(taskId),
      subagentsInFlight: readSubagentsInFlight(),
      worktreeLeaks,
      lastReconcileAtMs: lastReconcileAtMs(root),
      nowMs: Date.now()
    });
    const bracketLiveness = (reportWithMeta.inProgress ?? []).map((r) => ({
      taskId: r.taskId,
      runId: r.runId,
      process_alive: r.runId ? processAlive(r.runId) : null
    }));
    const slotOut = { ...slot, bracket_liveness: bracketLiveness };
    if (args.includes("--json")) {
      console.log(JSON.stringify(slotOut, null, 2));
    } else {
      printHumanSlotStatus(slot);
    }
    return 0;
  }
  if (args.includes("--snapshot")) {
    const sinceArg = flagValue(args, "--since");
    let reportWithMeta;
    try {
      ({ report: reportWithMeta } = await loadAndAggregate(root, sinceArg));
    } catch (e) {
      console.error(`fast-mode-telemetry: ${e.message}`);
      return 1;
    }
    let aggFile;
    try {
      aggFile = writeAggregateReport(reportWithMeta, root);
    } catch (e) {
      console.error(`fast-mode-telemetry: failed to write aggregate: ${e.message}`);
      return 1;
    }
    if (args.includes("--json")) {
      console.log(JSON.stringify(reportWithMeta, null, 2));
    } else {
      printHumanReport(reportWithMeta, aggFile);
    }
    return 0;
  }
  if (args.includes("--slots")) {
    const capArg = flagValue(args, "--cap");
    let cap = null;
    if (capArg !== void 0) {
      cap = Number(capArg);
      if (!Number.isFinite(cap) || cap < 0) {
        console.error(`fast-mode-telemetry: invalid --cap "${capArg}" (expected a non-negative number)`);
        return 1;
      }
    }
    let reportWithMeta;
    const useFast = process.env.QUAY_TELEMETRY_FAST_SLOTS === "1";
    try {
      if (useFast) {
        reportWithMeta = (await loadSlotsFast(root)).report;
      } else {
        ({ report: reportWithMeta } = await loadAndAggregate(root, null));
      }
    } catch (e) {
      console.error(`fast-mode-telemetry: ${e.message}`);
      return 1;
    }
    const slotsTotal = cap != null ? cap : null;
    const subagentsInFlight = readSubagentsInFlight();
    const realConcurrency = reportWithMeta.realInFlight + subagentsInFlight;
    const closedButLive = reportWithMeta.closedButLive ?? [];
    const occupiedSlots = realConcurrency + closedButLive.length;
    const slotsRemaining = cap != null ? Math.max(0, cap - occupiedSlots) : null;
    const lastReconcile = lastReconcileAtMs(root);
    const reconcile = computeReconcileCompliance(reportWithMeta.reconcilable.length, lastReconcile, Date.now());
    const out = {
      bracketsInFlight: reportWithMeta.inProgress.length,
      reconcilable: reportWithMeta.reconcilable.length,
      realInFlight: reportWithMeta.realInFlight,
      subagentsInFlight,
      realConcurrency,
      // occupancy.in_flight three-layer UNIFIED (AC39): the explicit occupancy alias the
      // accounting-emit auto path reads as its in_flight — the real concurrency signal, present
      // (0 when idle) even in a worktree with no `.quay/config.yml`. Same value as realConcurrency.
      inFlight: realConcurrency,
      closedButLive,
      occupiedSlots,
      slotsTotal,
      slotsRemaining,
      lastReconcileAtMs: lastReconcile,
      reconcileCompliant: reconcile.compliant,
      reconcileCompliantReason: reconcile.reason
    };
    if (args.includes("--json")) {
      console.log(JSON.stringify(out, null, 2));
    } else {
      const capPart = cap != null ? `, slots-total ${out.slotsTotal}, slots-remaining ${out.slotsRemaining}` : "";
      const closedPart = out.closedButLive.length > 0 ? `, closed-but-live ${out.closedButLive.map((c) => c.taskId).join(",")}` : "";
      const subPart = out.subagentsInFlight > 0 ? `, non-task subagents ${out.subagentsInFlight}` : "";
      console.log(
        `slot visibility: brackets-in-flight ${out.bracketsInFlight}, reconcilable ${out.reconcilable}, real-in-flight ${out.realInFlight}, real-concurrency ${out.realConcurrency}${subPart}${closedPart}, occupied ${out.occupiedSlots}${capPart}, reconcile-compliant ${out.reconcileCompliant}`
      );
    }
    return 0;
  }
  if (args.includes("--reconcile")) {
    try {
      writeReconcileInvocation(root);
    } catch (e) {
      console.error(`fast-mode-telemetry: failed to record reconcile invocation: ${e.message}`);
      return 1;
    }
    let reportWithMeta;
    try {
      ({ report: reportWithMeta } = await loadAndAggregate(root, null));
    } catch (e) {
      console.error(`fast-mode-telemetry: ${e.message}`);
      return 1;
    }
    const firstKnownCommitMsByTask = makeFirstKnownCommitMsByTask(root);
    const { closed, kept } = reconcileInFlight(reportWithMeta.inProgress, {
      executorGone: makeDefaultExecutorGone(root),
      firstKnownCommitMs: (taskId) => firstKnownCommitMsByTask(taskId)
    });
    let writeFailed = false;
    for (const c of closed) {
      const ev = buildEndEvent({
        taskId: c.taskId,
        runId: c.runId,
        outcome: c.outcome,
        reconcileReason: c.reconcileReason,
        executionCwd: process.cwd(),
        baseCommit: getBaseCommit(root),
        recordedAtMs: Date.now()
      });
      try {
        writeEvent(ev, root);
      } catch (e) {
        console.error(`fast-mode-telemetry: failed to write reconcile end for ${c.taskId} (${c.runId}): ${e.message}`);
        writeFailed = true;
      }
    }
    if (writeFailed) return 1;
    let finalReport;
    try {
      ({ report: finalReport } = await loadAndAggregate(root, null));
    } catch (e) {
      console.error(`fast-mode-telemetry: ${e.message}`);
      return 1;
    }
    const out = { closed, kept, inProgress: finalReport.inProgress };
    if (args.includes("--json")) {
      console.log(JSON.stringify(out, null, 2));
    } else {
      console.log(`reconcile: ${closed.length} closed, ${kept.length} kept, ${finalReport.inProgress.length} still in-progress`);
      for (const c of closed) console.log(`  closed: ${c.taskId} (runId ${c.runId}, ${c.reconcileReason}${c.startedAtMsUnreliable ? ", startedAtMs-unreliable" : ""})`);
      for (const k of kept) console.log(`  kept:   ${k.taskId} (runId ${k.runId}, ${k.keepReason ?? "no-evidence-of-gone"}${k.startedAtMsUnreliable ? ", startedAtMs-unreliable" : ""})`);
    }
    return 0;
  }
  console.log(usage2);
  return 0;
}
if (isDirectEntry(import.meta, void 0, "fast-mode-telemetry")) {
  main3(process.argv).then((code) => process.exit(code));
}

// .tmp-dist-publish-worktrees/publish-5xBrmt/scripts/driver-shared.ts
import fs11 from "node:fs";

// .tmp-dist-publish-worktrees/publish-5xBrmt/scripts/profile-policy.ts
var import_yaml3 = __toESM(require_dist());
import fs9 from "node:fs";
import path10 from "node:path";

// packages/quay/src/kernel/env-merge.ts
function mergeEnv(base, override) {
  const out = { ...base };
  for (const [k, v] of Object.entries(override)) {
    if (v === "") delete out[k];
    else out[k] = v;
  }
  return out;
}

// .tmp-dist-publish-worktrees/publish-5xBrmt/scripts/profile-policy.ts
var PERMISSION_MODES = ["acceptEdits", "auto", "bypassPermissions", "manual", "dontAsk", "plan"];
var EFFORT_LEVELS = ["low", "medium", "high", "xhigh", "max"];
function applyUnset(env, unset) {
  const out = { ...env };
  for (const k of unset) delete out[k];
  return out;
}
var PROFILE_DEFAULTS = {
  launcher: "",
  model: null,
  bare: false,
  auth: null,
  env: {},
  fallbackModel: null,
  permissionMode: null,
  effort: null
};
function field(declared, base, declaredSource, via) {
  if (declared !== void 0) return { value: declared ?? null, source: declaredSource, via };
  return base;
}
function resolveProfileTracked(config, profileName, _seen = /* @__PURE__ */ new Set()) {
  if (_seen.has(profileName)) {
    throw new Error(`profile extends cycle: ${[..._seen, profileName].join(" -> ")}`);
  }
  const profiles = config.profiles ?? {};
  const spec = profiles[profileName];
  if (!spec) throw new Error(`profile not found: "${profileName}"`);
  _seen.add(profileName);
  let base = {
    resolved: { ...PROFILE_DEFAULTS },
    sources: {
      launcher: { value: null, source: "default", via: null },
      model: { value: null, source: "default", via: null },
      permissionMode: { value: null, source: "default", via: null },
      effort: { value: null, source: "default", via: null }
    }
  };
  if (spec.extends) base = resolveProfileTracked(config, spec.extends, _seen);
  _seen.delete(profileName);
  const env = applyUnset(mergeEnv(base.resolved.env, spec.env ?? {}), spec.unset ?? []);
  const inherit = (b) => b.source === "profile" ? { value: b.value, source: "extends", via: b.via } : { ...b };
  return {
    resolved: {
      launcher: spec.launcher ?? base.resolved.launcher,
      model: spec.model !== void 0 ? spec.model : base.resolved.model,
      bare: spec.bare !== void 0 ? spec.bare : base.resolved.bare,
      auth: spec.auth !== void 0 ? spec.auth : base.resolved.auth,
      env,
      fallbackModel: spec.fallbackModel !== void 0 ? spec.fallbackModel : base.resolved.fallbackModel,
      permissionMode: spec.permissionMode !== void 0 ? spec.permissionMode : base.resolved.permissionMode,
      effort: spec.effort !== void 0 ? spec.effort : base.resolved.effort
    },
    sources: {
      launcher: field(spec.launcher, inherit(base.sources.launcher), "profile", profileName),
      model: field(spec.model, inherit(base.sources.model), "profile", profileName),
      permissionMode: field(spec.permissionMode, inherit(base.sources.permissionMode), "profile", profileName),
      effort: field(spec.effort, inherit(base.sources.effort), "profile", profileName)
    }
  };
}
function resolveProfile(config, profileName, _seen = /* @__PURE__ */ new Set()) {
  return resolveProfileTracked(config, profileName, _seen).resolved;
}
function resolveRole(config, roleName, opts = {}) {
  return resolveRoleTracked(config, roleName, opts).resolved;
}
function resolveRoleTracked(config, roleName, opts = {}) {
  const roles = config.roles ?? {};
  const role = roles[roleName];
  if (!role) throw new Error(`role not found: "${roleName}"`);
  const p = resolveProfileTracked(config, role.profile);
  const env = applyUnset(mergeEnv(p.resolved.env, role.env ?? {}), role.unset ?? []);
  let model = role.model !== void 0 ? role.model : p.resolved.model;
  const bare = role.bare !== void 0 ? role.bare : p.resolved.bare;
  const fallbackModel = p.resolved.fallbackModel;
  const sources = {
    launcher: { ...p.sources.launcher },
    model: field(role.model, p.sources.model, "role", roleName),
    permissionMode: field(role.permissionMode, p.sources.permissionMode, "role", roleName),
    effort: field(role.effort, p.sources.effort, "role", roleName)
  };
  const available = opts.modelAvailable ?? (() => true);
  if (model !== null && fallbackModel !== null && !available(model)) {
    model = fallbackModel;
    sources.model = { value: fallbackModel, source: "fallback", via: sources.model.via };
  }
  const permissionMode = role.permissionMode !== void 0 ? role.permissionMode : p.resolved.permissionMode;
  const effort = role.effort !== void 0 ? role.effort : p.resolved.effort;
  const resolved = {
    launcher: p.resolved.launcher,
    model,
    bare,
    auth: p.resolved.auth,
    env,
    fallbackModel,
    permissionMode,
    effort,
    name: role.name ?? roleName,
    // 角色层字段：⛔ 不读 profile（shared worker-default 上的黑名单会连坐 outer）。
    mcpBlacklist: role.mcpBlacklist ?? []
  };
  return {
    resolved,
    provenance: {
      role: roleName,
      profile: role.profile,
      fields: {
        launcher: sources.launcher,
        model: sources.model,
        permissionMode: sources.permissionMode,
        effort: sources.effort
      }
    }
  };
}
function closedSetError(layer, name, fieldName, value, allowed) {
  if (typeof value === "string" && allowed.includes(value)) return [];
  return [
    `${layer} "${name}": ${fieldName} must be one of ${allowed.map((v) => `"${v}"`).join(" | ")}, got ${JSON.stringify(value)} \u2014 closed enum (a value the CLI may add later is REJECTED by default, \u26D4 not "looks fine, let it through")`
  ];
}
function validateProfiles(config) {
  const errors = [];
  const profiles = config.profiles ?? {};
  const roles = config.roles ?? {};
  for (const [name, p] of Object.entries(profiles)) {
    if (p.auth !== void 0 && p.auth !== "key" && p.auth !== "token") {
      errors.push(`profile "${name}": auth must be "key" or "token", got "${String(p.auth)}"`);
    }
    if (p.bare === true && p.auth !== "key") {
      errors.push(
        `profile "${name}": bare=true requires auth="key" (ANTHROPIC_API_KEY), but auth=${p.auth === void 0 ? "undeclared" : `"${p.auth}"`} \u2014 bare + auth-token launcher fails 13/13 (AC142)`
      );
    }
    if (p.extends !== void 0 && !(p.extends in profiles)) {
      errors.push(`profile "${name}": extends references unknown profile "${p.extends}"`);
    }
    if (p.permissionMode !== void 0) {
      errors.push(...closedSetError("profile", name, "permissionMode", p.permissionMode, PERMISSION_MODES));
    }
    if (p.effort !== void 0) {
      errors.push(...closedSetError("profile", name, "effort", p.effort, EFFORT_LEVELS));
    }
    if ("mcpBlacklist" in p) {
      errors.push(
        `profile "${name}": mcpBlacklist is a ROLE-level field \u2014 putting it on a shared profile would blacklist MCP servers for every role sharing it (e.g. outer on worker-default)`
      );
    }
    if (p.extends !== void 0 && p.extends in profiles) {
      try {
        resolveProfile(config, name);
      } catch (e) {
        if (e instanceof Error && /cycle/.test(e.message)) errors.push(`profile "${name}": ${e.message}`);
      }
    }
  }
  for (const [name, r] of Object.entries(roles)) {
    if (!(r.profile in profiles)) {
      errors.push(`role "${name}": references unknown profile "${r.profile}"`);
    }
    if (r.mcpBlacklist !== void 0) {
      if (!Array.isArray(r.mcpBlacklist) || r.mcpBlacklist.some((s) => typeof s !== "string" || s.trim() === "")) {
        errors.push(`role "${name}": mcpBlacklist must be a non-empty-string array, got ${JSON.stringify(r.mcpBlacklist)}`);
      }
    }
    if (r.permissionMode !== void 0) {
      errors.push(...closedSetError("role", name, "permissionMode", r.permissionMode, PERMISSION_MODES));
    }
    if (r.effort !== void 0) {
      errors.push(...closedSetError("role", name, "effort", r.effort, EFFORT_LEVELS));
    }
  }
  return { ok: errors.length === 0, errors };
}
function readProfilesConfig(root) {
  const file = path10.join(root, ".quay", "profiles.yml");
  if (!fs9.existsSync(file)) throw new Error(`profiles config not found: ${file}`);
  const raw = fs9.readFileSync(file, "utf8");
  let doc;
  try {
    doc = (0, import_yaml3.parse)(raw);
  } catch (e) {
    throw new Error(`profiles config is not valid YAML: ${file} \u2014 ${e instanceof Error ? e.message : String(e)}`);
  }
  if (doc === null || typeof doc !== "object" || Array.isArray(doc)) {
    throw new Error(`profiles config must be a YAML mapping: ${file}`);
  }
  return doc;
}
function loadProfiles(root) {
  const config = readProfilesConfig(root);
  const v = validateProfiles(config);
  if (!v.ok) throw new Error(`profiles config invalid:
  - ${v.errors.join("\n  - ")}`);
  return config;
}

// packages/quay/src/kernel/proc-identity.ts
import fs10 from "node:fs";
import path11 from "node:path";
var defaultReader = (p) => {
  try {
    return fs10.readFileSync(p, "utf8");
  } catch {
    return null;
  }
};
function procCmdlinePath(pid, procRoot) {
  return path11.join(procRoot, String(pid), "cmdline");
}
function readProcCmdlineText(pid, procRoot = "/proc", reader = defaultReader) {
  const raw = readRaw(pid, procRoot, reader);
  return raw === null ? null : raw.replace(/\0/g, " ");
}
function readRaw(pid, procRoot, reader) {
  try {
    return reader(procCmdlinePath(pid, procRoot));
  } catch {
    return null;
  }
}

// .tmp-dist-publish-worktrees/publish-5xBrmt/scripts/driver-shared.ts
var WORKER_PROCESS_NAME = "quay-task-worker";
function resolveWorkerProcessName(root) {
  if (!root) return WORKER_PROCESS_NAME;
  try {
    const name = resolveRole(loadProfiles(root), "task-worker").name;
    return name && name.length > 0 ? name : WORKER_PROCESS_NAME;
  } catch {
    return WORKER_PROCESS_NAME;
  }
}
function readPidCmdline(pid, procDir = "/proc") {
  const text = readProcCmdlineText(pid, procDir);
  return text === null ? null : text.trim();
}
function hasLiveWorkerForTask(taskId, workerCmdlines, workerName = WORKER_PROCESS_NAME) {
  const re = new RegExp(`(^|[^a-zA-Z0-9_-])${escapeRegExp(taskId)}(?![a-zA-Z0-9_-])`);
  return workerCmdlines.some((cmd) => cmd.includes(workerName) && re.test(cmd));
}
function classifyOrphanDispatch(record, procDir = "/proc", workerName = WORKER_PROCESS_NAME) {
  const cmdline = readPidCmdline(record.workerPid, procDir);
  if (!cmdline) return "finalize";
  return hasLiveWorkerForTask(record.taskId, [cmdline], workerName) ? "adopt" : "finalize";
}
function classifyDispatchEntry(record, procDir = "/proc", workerName = WORKER_PROCESS_NAME) {
  return classifyOrphanDispatch(record, procDir, workerName) === "adopt" ? "live" : "residue";
}
function readDispatchStoreClassified(file, procDir = "/proc", workerName = WORKER_PROCESS_NAME) {
  const unreadable = (fileState) => ({
    status: "not-evaluated",
    fileState,
    file,
    entries: [],
    live: 0,
    residue: 0
  });
  let text;
  try {
    text = fs11.readFileSync(file, "utf8");
  } catch (e) {
    const code = e && typeof e === "object" && "code" in e ? String(e.code) : "";
    return unreadable(code === "ENOENT" ? "missing" : "unreadable");
  }
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    return unreadable("malformed");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return unreadable("malformed");
  const entries = [];
  for (const [taskId, value] of Object.entries(parsed)) {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      entries.push({ taskId, record: null, state: "not-evaluated", schema: null });
      continue;
    }
    const record = value;
    const schema = typeof record.schema === "string" && record.schema.length > 0 ? record.schema : null;
    const pid = typeof record.workerPid === "number" && Number.isFinite(record.workerPid) ? record.workerPid : null;
    const identityTask = typeof record.taskId === "string" && record.taskId.length > 0 ? record.taskId : taskId;
    if (pid === null) {
      entries.push({ taskId, record, state: "not-evaluated", schema });
      continue;
    }
    entries.push({
      taskId,
      record,
      state: classifyDispatchEntry({ taskId: identityTask, workerPid: pid }, procDir, workerName),
      schema
    });
  }
  return {
    status: "ok",
    fileState: "ok",
    file,
    entries,
    live: entries.filter((e) => e.state === "live").length,
    residue: entries.filter((e) => e.state === "residue").length
  };
}

// .tmp-dist-publish-worktrees/publish-5xBrmt/scripts/dist-stats.ts
var NOT_EVALUATED = "NOT-EVALUATED";
function nearestRankIndex(n, p) {
  return Math.min(n - 1, Math.max(0, Math.ceil(p * n) - 1));
}
function percentileOrNull(sorted, p) {
  if (sorted.length === 0) return null;
  return sorted[nearestRankIndex(sorted.length, p)];
}
function percentile(sorted, p) {
  return percentileOrNull(sorted, p) ?? NOT_EVALUATED;
}
function dist(xs) {
  if (xs.length === 0) {
    return { n: 0, min: NOT_EVALUATED, median: NOT_EVALUATED, p90: NOT_EVALUATED, max: NOT_EVALUATED, mean: NOT_EVALUATED };
  }
  const s = [...xs].sort((a, b) => a - b);
  return {
    n: s.length,
    min: s[0],
    median: percentile(s, 0.5),
    p90: percentile(s, 0.9),
    max: s[s.length - 1],
    mean: s.reduce((a, b) => a + b, 0) / s.length
  };
}

// .tmp-dist-publish-worktrees/publish-5xBrmt/scripts/duration-report.ts
function deltaMs(endMs, startMs) {
  if (endMs === null || startMs === null) return NOT_EVALUATED;
  return endMs - startMs;
}
function readJsonl(file) {
  let text = "";
  try {
    text = fs12.readFileSync(file, "utf8");
  } catch {
    return { present: false, records: [] };
  }
  const records = [];
  for (const line of text.split("\n")) {
    const t = line.trim();
    if (!t) continue;
    try {
      const r = JSON.parse(t);
      if (r && typeof r === "object" && !Array.isArray(r)) records.push(r);
    } catch {
    }
  }
  return { present: true, records };
}
function num(v) {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}
function iso(v) {
  if (typeof v !== "string") return null;
  const ms = Date.parse(v);
  return Number.isFinite(ms) ? ms : null;
}
function str(v) {
  return typeof v === "string" && v.trim() !== "" ? v : null;
}
function toAttemptRecord(rec) {
  const task = str(rec.task);
  if (task === null) return null;
  const tsMs = iso(rec.ts) ?? iso(rec.ended_at);
  if (tsMs === null) return null;
  const legacy = rec.legacy_lock_join;
  const legacyMismatch = legacy && typeof legacy === "object" && typeof legacy.mismatch === "boolean" ? legacy.mismatch : null;
  return {
    task,
    tsMs,
    runId: str(rec.run_id),
    finalState: str(rec.final_state),
    wallClockMs: num(rec.wall_clock_ms),
    // 新阶段字段：旧记录没有 ⇒ null（未评估）。`dispatched_at` 缺时**不**回退去读 `started_at`——
    // 那正是本任务要消灭的「同义字段悄悄兜底」，读者会以为读到了新口径。（两者同源，新记录必同时有。）
    // `dispatched_at` 是 `started_at` 的**正名**（同一个 startedAtMs 单一来源，见 computeOutcome 的注释）。
    // 故任务级的「首次派发」回退读 `started_at` 是**读同一个量**、不是同义字段兜底；回退发生过就如实标在
    // TaskRow.firstDispatchedSource 上（读者能分辨这条记录是哪一版写的）。⚠️ 但**尝试级**的分段差值
    // 不这样兜底（见上）：那需要 `worker_exited_at` 一起在，回退只会造出半真半假的段。
    dispatchedAtMs: iso(rec.dispatched_at) ?? iso(rec.started_at),
    dispatchedAtFromLegacyStart: iso(rec.dispatched_at) === null,
    workerExitedAtMs: iso(rec.worker_exited_at),
    faninEndedAtMs: iso(rec.fanin_ended_at),
    lockRequestedAtMs: iso(rec.lock_requested_at),
    lockAcquiredAtMs: iso(rec.lock_acquired_at),
    lockWaitMs: num(rec.fan_in_lock_wait_ms),
    suiteStartedAtMs: iso(rec.suite_started_at),
    suiteEndedAtMs: iso(rec.suite_ended_at),
    legacyLockJoinMismatch: legacyMismatch
  };
}
function readDispatchStoreState(root, nowMs, procDir = "/proc", workerName = resolveWorkerProcessName(root)) {
  const file = path12.join(root, ".quay", "worker-dispatch.json");
  const reading = readDispatchStoreClassified(file, procDir, workerName);
  const live = [];
  const residue = [];
  let notEvaluatedRecords = 0;
  for (const entry of reading.entries) {
    if (entry.state === "not-evaluated") {
      notEvaluatedRecords++;
      continue;
    }
    const o = entry.record ?? {};
    const dispatchedAtMs = num(o.startedAtMs);
    const base = {
      task: entry.taskId,
      runId: str(o.runId),
      workerPid: num(o.workerPid),
      dispatchedAtMs,
      schema: entry.schema,
      source: ".quay/worker-dispatch.json"
    };
    if (entry.state === "live") {
      live.push({
        ...base,
        ageMs: dispatchedAtMs === null ? NOT_EVALUATED : nowMs - dispatchedAtMs,
        terminal: false,
        state: "live"
      });
    } else {
      residue.push({ ...base, state: "residue" });
    }
  }
  return { status: reading.status, fileState: reading.fileState, live, residue, notEvaluatedRecords };
}
function readTaskStatuses(root) {
  const out = /* @__PURE__ */ new Map();
  const events = readJsonl(path12.join(root, ".quay", "task-status-events.jsonl"));
  for (const rec of events.records) {
    const task = str(rec.taskId);
    if (task === null) continue;
    const cur = out.get(task) ?? { readyAtMs: null, status: null };
    if (rec.to === "ready") {
      const ms = iso(rec.at) ?? iso(rec.recordedAt) ?? iso(rec.ts);
      if (ms !== null && (cur.readyAtMs === null || ms < cur.readyAtMs)) cur.readyAtMs = ms;
    }
    const to = str(rec.to);
    if (to !== null) cur.status = to;
    out.set(task, cur);
  }
  for (const id of listTaskIds(root)) {
    let status = null;
    try {
      const text = fs12.readFileSync(path12.join(root, "tasks", `${id}.md`), "utf8");
      const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
      if (m) status = frontmatterStatus(parseFrontmatterCompletely(m[1]));
    } catch {
      status = null;
    }
    const cur = out.get(id) ?? { readyAtMs: null, status: null };
    out.set(id, { readyAtMs: cur.readyAtMs, status: status ?? cur.status });
  }
  return out;
}
var TERMINAL_STATUSES = Object.freeze(["done", "needs-human", "superseded"]);
function isTerminalStatus(status) {
  if (status === null) return null;
  return TERMINAL_STATUSES.includes(status);
}
function buildDurationReport(opts) {
  const { root, sinceMs, untilMs } = opts;
  const nowMs = opts.nowMs ?? Date.now();
  const outcomeFile = path12.join(root, ".quay", "worker-outcome.jsonl");
  const outcome = readJsonl(outcomeFile);
  const inWindow = outcome.records.map(toAttemptRecord).filter((r) => r !== null).filter((r) => r.tsMs >= sinceMs && r.tsMs <= untilMs).sort((a, b) => a.tsMs - b.tsMs);
  const attemptMs = [];
  const implementationMs = [];
  const faninMs = [];
  const lockWaitMs = [];
  const suiteMs = [];
  const finalStates = {};
  let legacyComparable = 0;
  let legacyMismatch = 0;
  for (const r of inWindow) {
    if (r.wallClockMs !== null) attemptMs.push(r.wallClockMs);
    const impl = r.workerExitedAtMs === null ? NOT_EVALUATED : deltaMs(r.workerExitedAtMs, r.dispatchedAtMs);
    if (impl !== NOT_EVALUATED) implementationMs.push(impl);
    const fi = deltaMs(r.faninEndedAtMs, r.workerExitedAtMs);
    if (fi !== NOT_EVALUATED) faninMs.push(fi);
    if (r.lockWaitMs !== null) lockWaitMs.push(r.lockWaitMs);
    const suite = deltaMs(r.suiteEndedAtMs, r.suiteStartedAtMs);
    if (suite !== NOT_EVALUATED) suiteMs.push(suite);
    const fs22 = r.finalState ?? "unknown";
    finalStates[fs22] = (finalStates[fs22] ?? 0) + 1;
    if (r.legacyLockJoinMismatch !== null) {
      legacyComparable++;
      if (r.legacyLockJoinMismatch) legacyMismatch++;
    }
  }
  const dispatch = readDispatchStoreState(root, nowMs, opts.procDir, opts.workerName);
  const inFlight = dispatch.live;
  const inFlightAges = inFlight.map((a) => a.ageMs).filter((a) => a !== NOT_EVALUATED);
  const statuses = readTaskStatuses(root);
  const inFlightTaskSet = new Set(inFlight.map((a) => a.task));
  const firstDispatch = /* @__PURE__ */ new Map();
  const firstDispatchLegacy = /* @__PURE__ */ new Set();
  const lastAttemptEnd = /* @__PURE__ */ new Map();
  const attemptsByTask = /* @__PURE__ */ new Map();
  for (const r of outcome.records.map(toAttemptRecord)) {
    if (r === null) continue;
    const t = r.task;
    attemptsByTask.set(t, (attemptsByTask.get(t) ?? 0) + 1);
    const d = r.dispatchedAtMs ?? null;
    if (d !== null && (!firstDispatch.has(t) || d < firstDispatch.get(t))) {
      firstDispatch.set(t, d);
      if (r.dispatchedAtFromLegacyStart) firstDispatchLegacy.add(t);
      else firstDispatchLegacy.delete(t);
    }
    if (r.tsMs && (!lastAttemptEnd.has(t) || r.tsMs > lastAttemptEnd.get(t))) lastAttemptEnd.set(t, r.tsMs);
  }
  const rows = [];
  const queueWaits = [];
  const spans = [];
  const inFlightTasks = [];
  let nonTerminalUnknownReadyAt = 0;
  for (const [task, st] of statuses) {
    const first = firstDispatch.get(task) ?? null;
    const readyAt = st.readyAtMs;
    const terminal = isTerminalStatus(st.status);
    const attempts = attemptsByTask.get(task) ?? 0;
    const relevant = first !== null && first >= sinceMs && first <= untilMs || readyAt !== null && readyAt >= sinceMs && readyAt <= untilMs;
    if (relevant) {
      const qw = deltaMs(first, readyAt);
      if (qw !== NOT_EVALUATED) queueWaits.push(qw);
      const span = deltaMs(lastAttemptEnd.get(task) ?? null, first);
      if (span !== NOT_EVALUATED) spans.push(span);
      rows.push({ task, readyAtMs: readyAt, firstDispatchedAtMs: first, queueWaitMs: qw, terminal, status: st.status, attempts });
    }
    const hasAttempt = attempts > 0 || inFlightTaskSet.has(task);
    if (terminal === null) {
      if (hasAttempt) nonTerminalUnknownReadyAt++;
      continue;
    }
    if (terminal === false && hasAttempt) {
      const inflightDispatch = inFlight.find((a) => a.task === task)?.dispatchedAtMs ?? null;
      const ageBase = readyAt ?? first ?? inflightDispatch;
      inFlightTasks.push({
        task,
        readyAtMs: readyAt,
        ageMs: ageBase !== null ? nowMs - ageBase : NOT - EVALUATED,
        terminal: false,
        status: st.status
      });
    }
  }
  inFlightTasks.sort((a, b) => a.ageMs === NOT_EVALUATED ? 1 : b.ageMs === NOT_EVALUATED ? -1 : Number(b.ageMs) - Number(a.ageMs));
  const inFlightTaskAges = inFlightTasks.map((t) => t.ageMs).filter((a) => a !== NOT_EVALUATED);
  return {
    window: { sinceMs, sinceIso: new Date(sinceMs).toISOString(), untilMs, untilIso: new Date(untilMs).toISOString() },
    sources: {
      "worker-outcome.jsonl": { path: ".quay/worker-outcome.jsonl", present: outcome.present, records: outcome.present ? outcome.records.length : NOT_EVALUATED },
      // records = 文件中记录条数（live + residue + 结构不可读）；文件级未评估 ⇒ NOT-EVALUATED（⛔ 不报 0）。
      "worker-dispatch.json": {
        path: ".quay/worker-dispatch.json",
        present: dispatch.fileState !== "missing",
        records: dispatch.status === "ok" ? dispatch.live.length + dispatch.residue.length + dispatch.notEvaluatedRecords : NOT_EVALUATED
      },
      "task-status-events.jsonl": {
        path: ".quay/task-status-events.jsonl",
        present: fs12.existsSync(path12.join(root, ".quay", "task-status-events.jsonl")),
        records: fs12.existsSync(path12.join(root, ".quay", "task-status-events.jsonl")) ? readJsonl(path12.join(root, ".quay", "task-status-events.jsonl")).records.length : NOT_EVALUATED
      }
    },
    attempts: {
      finished: inWindow.length,
      attemptMs: dist(attemptMs),
      implementationMs: dist(implementationMs),
      faninMs: dist(faninMs),
      lockWaitMs: dist(lockWaitMs),
      suiteMs: dist(suiteMs),
      finalStates,
      legacyLockJoinComparable: legacyComparable === 0 ? NOT_EVALUATED : legacyComparable,
      legacyLockJoinMismatches: legacyComparable === 0 ? NOT_EVALUATED : legacyMismatch
    },
    inFlightAttempts: { count: inFlight.length, rows: inFlight, agesMs: dist(inFlightAges) },
    dispatchStore: {
      status: dispatch.status,
      fileState: dispatch.fileState,
      live: dispatch.live.length,
      residue: dispatch.residue.length,
      notEvaluatedRecords: dispatch.notEvaluatedRecords,
      residueRows: dispatch.residue
    },
    tasks: {
      finished: rows.length - inFlightTasks.length,
      queueWaitMs: dist(queueWaits),
      spanMs: dist(spans),
      nonTerminalUnknownReadyAt,
      firstDispatchFromLegacyStart: firstDispatchLegacy.size,
      rows
    },
    inFlightTasks: { count: inFlightTasks.length, rows: inFlightTasks, agesMs: dist(inFlightTaskAges) }
  };
}
function fmtMs(v) {
  if (v === NOT_EVALUATED) return NOT_EVALUATED;
  const s = v / 1e3;
  return `${s.toFixed(s >= 100 ? 0 : 1)}s`;
}
function fmtDist(d) {
  if (d.n === 0) return `n=0  ${NOT_EVALUATED}`;
  return `n=${d.n}  min=${fmtMs(d.min)}  median=${fmtMs(d.median)}  p90=${fmtMs(d.p90)}  max=${fmtMs(d.max)}  mean=${fmtMs(d.mean)}`;
}
function renderReport(r) {
  const L = [];
  L.push(`window: ${r.window.sinceIso} .. ${r.window.untilIso}`);
  L.push("");
  L.push("sources:");
  for (const [k, v] of Object.entries(r.sources)) {
    L.push(`  ${k}: ${v.present ? `present (${v.records} records)` : "ABSENT \u2192 \u8BE5\u6BB5 NOT-EVALUATED"}`);
  }
  L.push(
    `dispatch store: ${r.dispatchStore.status} (fileState=${r.dispatchStore.fileState})  live=${r.dispatchStore.live} residue=${r.dispatchStore.residue} not-evaluated-records=${r.dispatchStore.notEvaluatedRecords}`
  );
  if (r.dispatchStore.status !== "ok") {
    L.push(`  \u26A0\uFE0F \u8F7D\u4F53\u672A\u8BC4\u4F30\uFF08${r.dispatchStore.fileState}\uFF09\u21D2 \u5728\u98DE\u8BFB\u6570\u4E0D\u53EF\u5F97\uFF0C\u26D4 \u4E0D\u8BFB\u4F5C\u300C\u65E0\u5728\u98DE\u300D`);
  }
  if (r.dispatchStore.residue > 0) {
    L.push(`  \u26A0\uFE0F residue = \u8BB0\u5F55\u5728\u4F46 pid \u5DF2\u6B7B / cmdline \u5DF2\u4E0D\u662F\u672C\u4EFB\u52A1\u7684 worker \u21D2\u3010\u4E0D\u662F\u5728\u98DE\u3011\uFF0C\u4E5F\u3010\u4E0D\u662F\u6CA1\u6709\u5728\u98DE\u3011\uFF08\u5355\u5217\uFF0C\u26D4 \u4E0D\u8FDB\u53F3\u5220\u5931\u96C6\uFF09`);
    for (const x of r.dispatchStore.residueRows.slice(0, 10)) {
      L.push(`  residue        ${x.task}  pid=${x.workerPid ?? "?"}  run=${x.runId ?? "?"}`);
    }
    if (r.dispatchStore.residue > 10) L.push(`  \u2026 \u53E6 ${r.dispatchStore.residue - 10} \u6761 residue`);
  }
  L.push("");
  L.push(`attempts (finished in window: ${r.attempts.finished})`);
  L.push(`  attempt        ${fmtDist(r.attempts.attemptMs)}`);
  L.push(`  implementation ${fmtDist(r.attempts.implementationMs)}   (dispatched_at \u2192 worker_exited_at)`);
  L.push(`  fan-in         ${fmtDist(r.attempts.faninMs)}   (worker_exited_at \u2192 fanin_ended_at)`);
  L.push(`  lock wait      ${fmtDist(r.attempts.lockWaitMs)}   (lock_requested_at \u2192 lock_acquired_at; \u65B0\u7A97\u53E3\u53E3\u5F84)`);
  L.push(`  suite          ${fmtDist(r.attempts.suiteMs)}   (suite_started_at \u2192 suite_ended_at)`);
  L.push(`  final_state    ${Object.entries(r.attempts.finalStates).map(([k, v]) => `${k}=${v}`).join(" ") || NOT_EVALUATED}`);
  L.push(
    `  legacy lock join: comparable=${r.attempts.legacyLockJoinComparable} mismatched=${r.attempts.legacyLockJoinMismatches}   (\u65E7 (task,runId) \u53E3\u5F84\u4E0E\u5C1D\u8BD5\u7A97\u53E3\u53E3\u5F84\u4E0D\u4E00\u81F4\u7684\u6761\u6570\u2014\u2014\u8D1F\u63A7\u5236)`
  );
  L.push("");
  L.push(`right-censored \xB7 in-flight attempts: ${r.inFlightAttempts.count}   ages ${fmtDist(r.inFlightAttempts.agesMs)}`);
  for (const a of r.inFlightAttempts.rows.slice(0, 20)) {
    L.push(`  terminal=false  ${a.task}  run=${a.runId ?? "?"}  pid=${a.workerPid ?? "?"}  age=${fmtMs(a.ageMs)}  (${a.source})`);
  }
  if (r.inFlightAttempts.count > 20) L.push(`  \u2026 \u53E6 ${r.inFlightAttempts.count - 20} \u6761`);
  L.push("");
  L.push(`tasks (in window: ${r.tasks.finished} finished; right-censored set: ${r.inFlightTasks.count})`);
  L.push(`  queue wait     ${fmtDist(r.tasks.queueWaitMs)}   (ready_at \u2192 first dispatch)`);
  L.push(`  task span      ${fmtDist(r.tasks.spanMs)}   (first dispatch \u2192 last attempt end)`);
  if (r.tasks.firstDispatchFromLegacyStart > 0) {
    L.push(`  \u26A0\uFE0F ${r.tasks.firstDispatchFromLegacyStart} \u4E2A\u4EFB\u52A1\u7684\u9996\u6B21\u6D3E\u53D1\u53D6\u81EA\u56DE\u9000\u5B57\u6BB5 started_at\uFF08\u65E7\u8BB0\u5F55\u65E0 dispatched_at\uFF0C\u4E8C\u8005\u540C\u6E90\u540C\u4E00\u8BFB\u6570\uFF09`);
  }
  if (r.tasks.nonTerminalUnknownReadyAt > 0) {
    L.push(
      `  \u26A0\uFE0F ${r.tasks.nonTerminalUnknownReadyAt} \u4E2A\u6709\u5C1D\u8BD5\u7684\u4EFB\u52A1 status \u8BFB\u4E0D\u51FA \u21D2 \u672A\u8BC4\u4F30\uFF08\u26D4 \u4E0D\u8BA1\u5165\u4E0B\u9762\u7684 in-flight\uFF0C\u4E5F\u4E0D\u8BA1\u4E3A finished\uFF09 \u2014\u2014 \u53F3\u5220\u5931\u96C6\u5728\u8FD9\u6761\u8FB9\u754C\u4E0A\u4E0D\u5B8C\u6574\uFF0C\u8BFB\u8005\u636E\u6B64\u5224\u8BFB`
    );
  }
  L.push("");
  L.push(`right-censored \xB7 in-flight tasks (has attempt, no terminal event): ${r.inFlightTasks.count}   ages ${fmtDist(r.inFlightTasks.agesMs)}`);
  for (const t of r.inFlightTasks.rows.slice(0, 20)) {
    L.push(`  terminal=false  ${t.task}  status=${t.status ?? "?"}  age=${fmtMs(t.ageMs)}`);
  }
  if (r.inFlightTasks.count > 20) L.push(`  \u2026 \u53E6 ${r.inFlightTasks.count - 20} \u6761`);
  return L.join("\n");
}
var DEFAULT_WINDOW_MS = 7 * 24 * 60 * 60 * 1e3;
function parseWindow(argv, nowMs) {
  let sinceMs = nowMs - DEFAULT_WINDOW_MS;
  let untilMs = nowMs;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--since") {
      const raw = argv[++i];
      const ms = raw !== void 0 ? Date.parse(raw) : NaN;
      if (!Number.isFinite(ms)) return null;
      sinceMs = ms;
    } else if (argv[i] === "--until") {
      const raw = argv[++i];
      const ms = raw !== void 0 ? Date.parse(raw) : NaN;
      if (!Number.isFinite(ms)) return null;
      untilMs = ms;
    }
  }
  if (sinceMs > untilMs) return null;
  return { sinceMs, untilMs };
}
function main4(argv) {
  const root = flagValue(argv, "--root") ?? process.cwd();
  const win = parseWindow(argv, Date.now());
  if (win === null) {
    process.stderr.write(
      "duration-report: bad usage \u2014 --since/--until must be Date.parse-able and since <= until\nusage: duration-report.ts [--root <dir>] [--since <ISO>] [--until <ISO>] [--json]\n"
    );
    return 1;
  }
  const report = buildDurationReport({ root, sinceMs: win.sinceMs, untilMs: win.untilMs });
  if (argv.includes("--json")) process.stdout.write(`${JSON.stringify(report, null, 2)}
`);
  else process.stdout.write(`${renderReport(report)}
`);
  return 0;
}
if (isDirectEntry(import.meta, void 0, "duration-report")) process.exit(main4(process.argv.slice(2)));

// .tmp-dist-publish-worktrees/publish-5xBrmt/scripts/measure-trend-check.ts
import fs13 from "node:fs";
import path13 from "node:path";
import crypto from "node:crypto";

// .tmp-dist-publish-worktrees/publish-5xBrmt/scripts/source-text-lib.ts
function lastSuiteStartOffset(text) {
  const re = /^__FANIN_SUITE_START__(?:\s|$)/gm;
  let last = -1;
  let m;
  while ((m = re.exec(text)) !== null) last = m.index;
  return last;
}

// .tmp-dist-publish-worktrees/publish-5xBrmt/scripts/measure-trend-check.ts
init_worktree_namespace();
var REPO_ROOT = repoRoot();
var DEFAULT_HISTORY_FILE = path13.join(REPO_ROOT, ".quay", "measure-history.jsonl");
var DEFAULT_LOG_FILE = path13.join(REPO_ROOT, ".quay", "full-suite.log");
var DEFAULT_RELATIVE_FACTOR = 2;
var DEFAULT_ABSOLUTE_MS = 3e4;
var DEFAULT_SMALL_TEST_MS = 5e3;
function normalizePerFileKey(file, worktreeDir) {
  const segment = path13.basename(worktreeDir && worktreeDir.length > 0 ? worktreeDir : DEFAULT_WORKTREE_NAMESPACE_NAME);
  const escaped = escapeRegExp(segment);
  const m = file.match(new RegExp(`^.*/${escaped}/[^/]+/(.+)$`));
  return m ? m[1] : file;
}
function parsePerFileLines(text, worktreeDir) {
  const out = [];
  const mk = lastSuiteStartOffset(text);
  const body = mk === -1 ? text : text.slice(mk);
  for (const line of body.split("\n")) {
    const m = line.match(/^__PERFILE__ duration_ms=([0-9.]+) (\S+) passed=(true|false)(?: end_ms=([0-9]+))?(?: cpu_ms=([0-9.]+))?(?: mem_peak_kb=([0-9.]+))?$/);
    if (m) {
      const dur = parseFloat(m[1]);
      if (Number.isFinite(dur) && dur > 0) {
        const rec = { file: normalizePerFileKey(m[2], worktreeDir), durationMs: dur, passed: m[3] === "true" };
        if (m[4] != null) {
          const endedAtMs = Number(m[4]);
          if (Number.isFinite(endedAtMs)) {
            rec.endedAtMs = endedAtMs;
            rec.startedAtMs = endedAtMs - dur;
          }
        }
        if (m[5] != null) {
          const cpuMs = Number(m[5]);
          if (Number.isFinite(cpuMs) && cpuMs >= 0) {
            rec.cpuMs = cpuMs;
          }
        }
        if (m[6] != null) {
          const memPeakKb = Number(m[6]);
          if (Number.isFinite(memPeakKb) && memPeakKb >= 0) {
            rec.memPeakKb = memPeakKb;
          }
        }
        out.push(rec);
      }
    }
  }
  return out;
}
function computeLogDigest(records) {
  const canonical = records.map((r) => `${r.file}:${r.durationMs}:${r.passed}`).sort().join("\n");
  return crypto.createHash("sha256").update(canonical).digest("hex").slice(0, 16);
}
function readHistoryRounds(historyFile) {
  const rounds = [];
  if (!fs13.existsSync(historyFile)) return rounds;
  for (const line of fs13.readFileSync(historyFile, "utf8").split("\n")) {
    if (!line.trim()) continue;
    try {
      const parsed = JSON.parse(line);
      if (typeof parsed?.round !== "number" || typeof parsed?.file !== "string") continue;
      let bucket = rounds.find((r) => r.round === parsed.round);
      if (!bucket) {
        bucket = { round: parsed.round, runAt: parsed.runAt ?? "", records: /* @__PURE__ */ new Map() };
        rounds.push(bucket);
      }
      bucket.records.set(parsed.file, parsed);
    } catch {
    }
  }
  rounds.sort((a, b) => a.round - b.round);
  return rounds;
}
function landMeasureHistory(opts) {
  const repoRoot2 = opts.repoRoot ?? REPO_ROOT;
  const historyFile = opts.historyFile ?? path13.join(repoRoot2, ".quay", "measure-history.jsonl");
  const logFile = opts.logFile ?? path13.join(repoRoot2, ".quay", "full-suite.log");
  if (!fs13.existsSync(logFile)) return { landed: false, round: lastRound(historyFile), files: 0, reason: "no-log" };
  const records = parsePerFileLines(fs13.readFileSync(logFile, "utf8"), resolveWorktreeNamespace(repoRoot2).dir);
  if (records.length === 0) return { landed: false, round: lastRound(historyFile), files: 0, reason: "no-perfile-lines" };
  const digest = computeLogDigest(records);
  const prior = readHistoryRounds(historyFile);
  const last = prior.length > 0 ? prior[prior.length - 1] : null;
  if (last) {
    const lastDigest = last.records.get(last.records.keys().next().value)?.logDigest;
    let lastRoundDigest = lastDigest;
    if (!lastRoundDigest) {
      for (const r of last.records.values()) {
        if (r.logDigest) {
          lastRoundDigest = r.logDigest;
          break;
        }
      }
    }
    if (lastRoundDigest && lastRoundDigest === digest) {
      return { landed: false, round: last.round, files: records.length, reason: "duplicate-log" };
    }
  }
  const round = (last?.round ?? 0) + 1;
  const runAt = opts.runAt ?? (/* @__PURE__ */ new Date()).toISOString();
  const laneCount = opts.laneCount ?? 0;
  fs13.mkdirSync(path13.dirname(historyFile), { recursive: true });
  const lines = records.map(
    (r) => JSON.stringify({
      round,
      runAt,
      file: r.file,
      durationMs: Math.round(r.durationMs * 1e3) / 1e3,
      passed: r.passed,
      laneCount,
      logDigest: digest
    }) + "\n"
  ).join("");
  fs13.appendFileSync(historyFile, lines, "utf8");
  return { landed: true, round, files: records.length };
}
function lastRound(historyFile) {
  const rounds = readHistoryRounds(historyFile);
  return rounds.length > 0 ? rounds[rounds.length - 1].round : 0;
}
function compareLastTwoRounds(historyFile, opts) {
  const relativeFactor = opts?.relativeFactor ?? DEFAULT_RELATIVE_FACTOR;
  const absoluteMs = opts?.absoluteMs ?? DEFAULT_ABSOLUTE_MS;
  const smallTestMs = opts?.smallTestMs ?? DEFAULT_SMALL_TEST_MS;
  const useHistVariance = opts?.histVariance ?? true;
  const rounds = readHistoryRounds(historyFile);
  if (rounds.length < 2) return [];
  const prev = rounds[rounds.length - 2].records;
  const curr = rounds[rounds.length - 1].records;
  const histMax = /* @__PURE__ */ new Map();
  if (useHistVariance) {
    for (const r of rounds.slice(0, rounds.length - 1)) {
      for (const [file, rec] of r.records) {
        if (rec.durationMs > (histMax.get(file) ?? 0)) histMax.set(file, rec.durationMs);
      }
    }
  }
  const reports = [];
  for (const [file, currRec] of curr) {
    if (currRec.durationMs <= 0) continue;
    const prevRec = prev.get(file);
    if (!prevRec || prevRec.durationMs <= 0) continue;
    const prevMs = prevRec.durationMs;
    const currMs = currRec.durationMs;
    const growthMs = currMs - prevMs;
    if (growthMs <= 0) continue;
    const ratio = prevMs > 0 ? currMs / prevMs : Number.POSITIVE_INFINITY;
    const isSmallTest = prevMs < smallTestMs;
    const withinHistMax = useHistVariance && (histMax.get(file) ?? 0) > 0 && currMs <= histMax.get(file);
    const rel = !isSmallTest && prevMs > 0 && ratio >= relativeFactor && !withinHistMax;
    const abs = growthMs > absoluteMs && !withinHistMax;
    if (rel || abs) {
      reports.push({ file, prevMs, currMs, growthMs, ratio, reason: rel ? "relative" : "absolute" });
    }
  }
  reports.sort((a, b) => b.growthMs - a.growthMs);
  return reports;
}
function formatGrowthReport(g) {
  return `growth: ${g.file} ${g.prevMs} -> ${g.currMs} ms (+${g.growthMs} ms, ${g.ratio.toFixed(2)}x, ${g.reason})`;
}
function formatGrowthJson(g) {
  return JSON.stringify({
    type: "growth",
    file: g.file,
    prevMs: g.prevMs,
    currMs: g.currMs,
    growthMs: g.growthMs,
    ratio: Math.round(g.ratio * 100) / 100,
    reason: g.reason
  });
}
var isDirect = process.argv[1] && path13.basename(process.argv[1]).replace(/\.(?:js|ts|mjs)$/, "") === "measure-trend-check";
if (isDirect) {
  const argv = process.argv.slice(2);
  if (argv.includes("--help") || argv.includes("-h")) {
    process.stdout.write(
      `measure-trend-check.ts \u2014 land per-file test durations into .quay/measure-history.jsonl, then report single-file duration GROWTH.
usage: node --experimental-strip-types plugin/scripts/measure-trend-check.ts [--history <file>] [--log <file>] [--relative-factor <n>] [--absolute-ms <n>] [--small-test-ms <n>] [--json] [--no-land]
`
    );
    process.exit(0);
  }
  const historyFile = flagValue(argv, "--history") ?? DEFAULT_HISTORY_FILE;
  const logFile = flagValue(argv, "--log") ?? DEFAULT_LOG_FILE;
  const relativeFactorRaw = Number(flagValue(argv, "--relative-factor") ?? String(DEFAULT_RELATIVE_FACTOR));
  const absoluteMsRaw = Number(flagValue(argv, "--absolute-ms") ?? String(DEFAULT_ABSOLUTE_MS));
  const smallTestMsRaw = Number(flagValue(argv, "--small-test-ms") ?? String(DEFAULT_SMALL_TEST_MS));
  const relativeFactor = Number.isFinite(relativeFactorRaw) && relativeFactorRaw > 1 ? relativeFactorRaw : DEFAULT_RELATIVE_FACTOR;
  const absoluteMs = Number.isFinite(absoluteMsRaw) && absoluteMsRaw > 0 ? absoluteMsRaw : DEFAULT_ABSOLUTE_MS;
  const smallTestMs = Number.isFinite(smallTestMsRaw) && smallTestMsRaw > 0 ? smallTestMsRaw : DEFAULT_SMALL_TEST_MS;
  const json = argv.includes("--json");
  const noLand = argv.includes("--no-land");
  let land = null;
  if (!noLand) {
    land = landMeasureHistory({ historyFile, logFile, repoRoot: REPO_ROOT });
  }
  const growth = compareLastTwoRounds(historyFile, { relativeFactor, absoluteMs, smallTestMs });
  if (json) {
    for (const g of growth) process.stdout.write(formatGrowthJson(g) + "\n");
    process.stdout.write(
      JSON.stringify({
        type: "summary",
        history: historyFile,
        landed: land?.landed ?? false,
        round: land?.round ?? lastRound(historyFile),
        files: land?.files ?? 0,
        comparedRounds: growth.length > 0 ? (land?.round ?? lastRound(historyFile)) - 1 : lastRound(historyFile) - 1,
        slowFiles: growth.length,
        relativeFactor,
        absoluteMs
      }) + "\n"
    );
  } else {
    if (land) {
      if (land.landed) process.stdout.write(`measure-trend: landed round ${land.round} (${land.files} files) to ${historyFile}
`);
      else if (land.reason === "duplicate-log") process.stdout.write(`measure-trend: log already landed as round ${land.round} \u2014 no-op
`);
    }
    process.stdout.write(`measure-trend: comparing last two rounds of ${historyFile}
`);
    for (const g of growth) process.stdout.write(formatGrowthReport(g) + "\n");
    if (growth.length === 0) process.stdout.write("measure-trend: no single-file duration growth past baseline\n");
  }
}

// .tmp-dist-publish-worktrees/publish-5xBrmt/scripts/suite-lock-slots.ts
import fs14 from "node:fs";
import path14 from "node:path";
import { execFileSync as execFileSync3 } from "node:child_process";
function envValOrUndefined(name) {
  const v = process.env[name];
  return v === void 0 || v === "" ? void 0 : v;
}
function slotVal(name) {
  const v = envValOrUndefined(name);
  return v !== void 0 && /^[0-9]+$/.test(v) && Number(v) >= 1 ? v : void 0;
}
function clampCount(v) {
  const raw = Number(v);
  return raw >= 1 ? raw : 1;
}
function fileSlotVal(base) {
  const b = base ?? suiteLockBase(process.cwd());
  const file = `${b}.concurrency`;
  if (!fs14.existsSync(file)) return void 0;
  const v = fs14.readFileSync(file, "utf8").trim();
  return v !== "" && /^[0-9]+$/.test(v) && Number(v) >= 1 ? v : void 0;
}
function suiteLockSlotResolution(base) {
  const resolvedBase = base ?? suiteLockBase(process.cwd());
  const seam = slotVal("RESOURCE_GATE_CONCURRENT_SUITES");
  if (seam !== void 0) return { count: clampCount(seam), source: "seam", base: resolvedBase };
  const file = fileSlotVal(resolvedBase);
  if (file !== void 0) return { count: clampCount(file), source: "file", base: resolvedBase };
  const knob = slotVal("QUAY_MAX_CONCURRENT_SUITES");
  if (knob !== void 0) return { count: clampCount(knob), source: "knob", base: resolvedBase };
  return { count: 1, source: "default", base: resolvedBase };
}
function suiteLockSlotCount(base) {
  return suiteLockSlotResolution(base).count;
}
function suiteLockSlotPaths(base) {
  const count = suiteLockSlotCount(base);
  const out = [];
  for (let i = 0; i < count; i++) out.push(`${base}.${i}`);
  return out;
}
function suiteLockBase(root) {
  const envOverride = process.env.FULL_SUITE_LOCK_FILE;
  if (envOverride) return envOverride;
  let commonDir = null;
  try {
    commonDir = execFileSync3("git", ["rev-parse", "--git-common-dir"], { cwd: root, encoding: "utf8" }).trim();
  } catch {
    commonDir = null;
  }
  if (!commonDir) commonDir = ".git";
  return path14.join(path14.resolve(root, commonDir), "full-suite.lock");
}
function probeLockHeld(lockFile) {
  if (!fs14.existsSync(path14.dirname(lockFile))) return false;
  try {
    execFileSync3("flock", ["-n", lockFile, "true"], { stdio: "ignore" });
    return false;
  } catch {
    return true;
  }
}
var usage3 = [
  "suite-lock-slots.ts \u2014 TS \u4FA7 suite \u69FD\u8DEF\u5F84\u552F\u4E00\u5B9E\u73B0 (gap-suite-concurrency-ff-gate-and-slot-ssot)",
  "",
  "Usage:",
  "  node --experimental-strip-types suite-lock-slots.ts --base <lock-file-base>",
  "      print the S slot paths (`base.0`..`base.S-1`) one per line (S = seam \u2192 `<base>.concurrency` \u2192 knob \u2192 1).",
  "  node --experimental-strip-types suite-lock-slots.ts --root <repo> [--count]",
  "      resolve the repo's suite-lock base and print its S slot paths; --count prints only S (the",
  "      `.concurrency` file next to the resolved base is honored \u2014 the AC3 negative-control surface).",
  "  node --experimental-strip-types suite-lock-slots.ts [--root <repo>|--base <lock-file-base>] --resolution",
  "      print the effective S WITH its source as JSON: {count, source: seam|file|knob|default, base}.",
  "      Same precedence as the bash canonical's `suite_slot_resolution` (AC1 cross-consumer reading).",
  "  node --experimental-strip-types suite-lock-slots.ts --help",
  "",
  "Exit codes: 0 always (import-only module; the CLI is a convenience)."
].join("\n");
function main5(argv) {
  const args = argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) {
    console.log(usage3);
    return 0;
  }
  const flagVal = (name) => flagValue(args, name);
  const baseArg = flagVal("--base");
  const rootArg = flagVal("--root");
  if (args.includes("--resolution")) {
    const res = suiteLockSlotResolution(baseArg ?? (rootArg ? suiteLockBase(path14.resolve(rootArg)) : void 0));
    console.log(JSON.stringify(res));
    return 0;
  }
  if (baseArg) {
    for (const p of suiteLockSlotPaths(baseArg)) console.log(p);
    return 0;
  }
  if (rootArg) {
    const base = suiteLockBase(path14.resolve(rootArg));
    if (args.includes("--count")) {
      console.log(suiteLockSlotCount(base));
      return 0;
    }
    for (const p of suiteLockSlotPaths(base)) console.log(p);
    return 0;
  }
  if (args.includes("--count")) {
    console.log(suiteLockSlotCount());
    return 0;
  }
  console.error(usage3);
  return 2;
}
if (isDirectEntry(import.meta, void 0, "suite-lock-slots")) {
  process.exitCode = main5(process.argv);
}

// .tmp-dist-publish-worktrees/publish-5xBrmt/scripts/quay-state-paths.ts
import path15 from "node:path";
var QUAY_DIR = ".quay";
var FULL_SUITE_STATE_REL = path15.join(QUAY_DIR, "full-suite-state.json");
var VERIFICATION_ROUND_REL = path15.join(QUAY_DIR, "verification-round.jsonl");
function fullSuiteStatePath(root) {
  return path15.join(root, FULL_SUITE_STATE_REL);
}
function verificationRoundPath(root) {
  return path15.join(root, VERIFICATION_ROUND_REL);
}

// .tmp-dist-publish-worktrees/publish-5xBrmt/scripts/suite-evidence-report.ts
var PREBUILT_DIST_BUNDLES = [
  "packages/quay/dist/quay.js",
  "packages/quay-native/dist/quay-native.js",
  "plugin/vendor/quay/dist/quay.js",
  "plugin/vendor/quay-native/dist/quay-native.js"
];
var PREBUILT_DIST_SOURCE_DIRS = [
  "packages/quay/src",
  "packages/quay/bin",
  "packages/quay-native/src",
  "packages/quay-native/bin"
];
var MAX_LOG_BYTES = 64 * 1024 * 1024;
var LOG_HEAD_BYTES = 8 * 1024;
function errorMessage(e) {
  return e instanceof Error ? e.message : String(e);
}
function readTextFile(file) {
  try {
    const text = fs15.readFileSync(file, "utf8");
    return { status: "present", text };
  } catch (e) {
    const code = e.code;
    if (code === "ENOENT" || code === "ENOTDIR") return { status: "absent" };
    return { status: "unreadable", error: errorMessage(e) };
  }
}
function readJsonCarrier(file) {
  const r = readTextFile(file);
  if (r.status !== "present") return { carrier: { path: file, status: r.status, error: r.error }, value: null, parsed: false };
  try {
    const value = JSON.parse(r.text);
    if (value === null || typeof value !== "object" || Array.isArray(value)) {
      return { carrier: { path: file, status: "present" }, value: null, parsed: false, parseError: "not a JSON object" };
    }
    return { carrier: { path: file, status: "present" }, value, parsed: true };
  } catch (e) {
    return { carrier: { path: file, status: "present" }, value: null, parsed: false, parseError: errorMessage(e) };
  }
}
function readSuiteState(stateFile) {
  const r = readJsonCarrier(stateFile);
  if (r.parsed) return { carrier: r.carrier, value: r.value, parsed: true };
  if (r.carrier.status === "present") {
    return { carrier: { path: stateFile, status: "unreadable", error: `unparseable state JSON: ${r.parseError}` }, value: null, parsed: false };
  }
  return { carrier: r.carrier, value: null, parsed: false };
}
function readLogRunId(file) {
  let fd = null;
  try {
    fd = fs15.openSync(file, "r");
    const buf = Buffer.alloc(LOG_HEAD_BYTES);
    const n = fs15.readSync(fd, buf, 0, LOG_HEAD_BYTES, 0);
    const head = buf.subarray(0, n).toString("utf8");
    const m = /SUITE-RUN-START\b[^\n]*\brunId=(\S+)/.exec(head);
    return m ? m[1] : null;
  } catch {
    return null;
  } finally {
    if (fd !== null) {
      try {
        fs15.closeSync(fd);
      } catch {
      }
    }
  }
}
function discoverSuiteLog(stateDir, runId) {
  let names = [];
  try {
    names = fs15.readdirSync(stateDir);
  } catch {
    names = [];
  }
  const candidates = names.filter((n) => n === "full-suite.log" || /^fan-in-suite-.*\.log$/.test(n)).map((n) => path16.join(stateDir, n)).filter((p) => {
    try {
      return fs15.statSync(p).isFile();
    } catch {
      return false;
    }
  }).sort((a, b) => {
    try {
      return fs15.statSync(b).mtimeMs - fs15.statSync(a).mtimeMs;
    } catch {
      return 0;
    }
  });
  if (candidates.length === 0) {
    return { carrier: { path: null, status: "absent" }, logRunId: null, runIdMatch: null, truncated: false, text: null, candidates: [] };
  }
  let chosen = null;
  let chosenRunId = null;
  for (const p of candidates) {
    const id = readLogRunId(p);
    if (runId !== null && id === runId) {
      chosen = p;
      chosenRunId = id;
      break;
    }
  }
  if (chosen === null) {
    chosen = candidates[0];
    chosenRunId = readLogRunId(chosen);
  }
  let truncated = false;
  let text = null;
  let error;
  try {
    const size = fs15.statSync(chosen).size;
    if (size > MAX_LOG_BYTES) {
      truncated = true;
      const fd = fs15.openSync(chosen, "r");
      try {
        const buf = Buffer.alloc(MAX_LOG_BYTES);
        const n = fs15.readSync(fd, buf, 0, MAX_LOG_BYTES, size - MAX_LOG_BYTES);
        text = buf.subarray(0, n).toString("utf8");
      } finally {
        fs15.closeSync(fd);
      }
    } else {
      text = fs15.readFileSync(chosen, "utf8");
    }
  } catch (e) {
    error = errorMessage(e);
  }
  const runIdMatch = runId !== null && chosenRunId !== null ? chosenRunId === runId : null;
  if (text === null) {
    return { carrier: { path: chosen, status: "unreadable", error }, logRunId: chosenRunId, runIdMatch, truncated, text: null, candidates };
  }
  if (text.length === 0) {
    return { carrier: { path: chosen, status: "unreadable", error: "empty log" }, logRunId: chosenRunId, runIdMatch, truncated, text, candidates };
  }
  return { carrier: { path: chosen, status: "present" }, logRunId: chosenRunId, runIdMatch, truncated, text, candidates };
}
function asRecord(v) {
  return v !== null && typeof v === "object" && !Array.isArray(v) ? v : null;
}
function asArray(v) {
  return Array.isArray(v) ? v : null;
}
function asNum(v) {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}
function asStr(v) {
  return typeof v === "string" ? v : null;
}
function phaseWall(round, phase) {
  const arr = asArray(round.phases);
  if (arr === null) return NOT_EVALUATED;
  for (const raw of arr) {
    const p = asRecord(raw);
    if (p !== null && asStr(p.phase) === phase) return asNum(p.wall_ms) ?? NOT_EVALUATED;
  }
  return NOT_EVALUATED;
}
function normalizeTimestamp(v) {
  if (typeof v === "string") {
    const ms = Date.parse(v);
    return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
  }
  if (typeof v === "number" && Number.isFinite(v)) {
    const ms = v > 1e12 ? v : v * 1e3;
    return new Date(ms).toISOString();
  }
  return null;
}
function toFailureRows(v, derivedTag) {
  const arr = asArray(v);
  if (arr === null) return [];
  const out = [];
  for (const raw of arr) {
    const f = asRecord(raw);
    if (f === null) continue;
    const line = asStr(f.line);
    if (line === null) continue;
    out.push({
      line,
      file: asStr(f.file),
      staticCheck: f.staticCheck === true,
      derived: asStr(f.derived) ?? derivedTag
    });
  }
  return out;
}
function newestTsMtime(dir) {
  let newest = null;
  const walk = (d) => {
    let entries;
    try {
      entries = fs15.readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      if (ent.name === "node_modules" || ent.name === ".git") continue;
      const p = path16.join(d, ent.name);
      if (ent.isDirectory()) {
        walk(p);
      } else if (ent.isFile() && ent.name.endsWith(".ts")) {
        try {
          const m = fs15.statSync(p).mtimeMs;
          if (newest === null || m > newest) newest = m;
        } catch {
        }
      }
    }
  };
  walk(dir);
  return newest;
}
function readBuildReading(root) {
  const sourceMt = [];
  const unreadableSourceDirs = [];
  for (const rel of PREBUILT_DIST_SOURCE_DIRS) {
    const m = newestTsMtime(path16.join(root, rel));
    if (m === null) unreadableSourceDirs.push(rel);
    else sourceMt.push(m);
  }
  const newestSource = sourceMt.length > 0 ? Math.max(...sourceMt) : null;
  const bundles = PREBUILT_DIST_BUNDLES.map((rel) => {
    const p = path16.join(root, rel);
    let present = false;
    let mtime = null;
    try {
      const st = fs15.statSync(p);
      present = st.isFile();
      mtime = present ? st.mtimeMs : null;
    } catch {
      present = false;
    }
    return {
      path: rel,
      present,
      mtimeIso: mtime === null ? null : new Date(mtime).toISOString(),
      stale: !present || newestSource === null || mtime === null ? null : mtime < newestSource
    };
  });
  const missing = bundles.filter((b) => !b.present).map((b) => b.path);
  const stale = bundles.filter((b) => b.stale === true).map((b) => b.path);
  let status;
  if (missing.length > 0) status = "missing";
  else if (stale.length > 0) status = "stale";
  else if (newestSource === null) status = NOT_EVALUATED;
  else status = "ok";
  return {
    status,
    bundles,
    newestSourceMtimeIso: newestSource === null ? null : new Date(newestSource).toISOString(),
    missing,
    stale,
    unreadableSourceDirs
  };
}
function readLockReading(root) {
  try {
    const base = suiteLockBase(root);
    const slots = suiteLockSlotCount(base);
    const paths = suiteLockSlotPaths(base);
    const heldSlots = paths.map((slot) => ({ slot, held: probeLockHeld(slot) }));
    return { status: "ok", base, slots, held: heldSlots.filter((s) => s.held).length, heldSlots };
  } catch (e) {
    return { status: NOT_EVALUATED, base: null, slots: NOT_EVALUATED, held: NOT_EVALUATED, heldSlots: [], error: errorMessage(e) };
  }
}
function oomFromValue(v) {
  if (v === "unknown") return "unknown";
  const n = asNum(v);
  return n === null ? NOT_EVALUATED : n;
}
function readOomReading(stateDir, runId, state) {
  const empty = {
    status: NOT_EVALUATED,
    source: null,
    oom: NOT_EVALUATED,
    oomKill: NOT_EVALUATED,
    peakBytes: NOT_EVALUATED,
    memoryMaxBytes: NOT_EVALUATED,
    telemetry: NOT_EVALUATED
  };
  if (runId !== null) {
    const file = path16.join(stateDir, `suite-memory-evidence-${runId}.json`);
    const r = readJsonCarrier(file);
    if (r.parsed && r.value) {
      return {
        status: "ok",
        source: file,
        oom: oomFromValue(r.value.oom),
        oomKill: oomFromValue(r.value.oomKill),
        peakBytes: asNum(r.value.peakBytes) ?? NOT_EVALUATED,
        memoryMaxBytes: asNum(r.value.memoryMaxBytes) ?? NOT_EVALUATED,
        telemetry: asStr(r.value.telemetry) ?? NOT_EVALUATED
      };
    }
  }
  if (state !== null && ("oomKill" in state || "telemetry" in state)) {
    return {
      ...empty,
      source: "full-suite-state.json",
      oomKill: oomFromValue(state.oomKill),
      telemetry: asStr(state.telemetry) ?? NOT_EVALUATED
    };
  }
  return empty;
}
function readLoadReading(stateDir, runId) {
  const empty = { status: NOT_EVALUATED, source: null, samples: NOT_EVALUATED, last: null };
  if (runId === null) return empty;
  const file = path16.join(stateDir, `suite-load-${runId}.jsonl`);
  const r = readTextFile(file);
  if (r.status !== "present" || r.text === void 0) return empty;
  const lines = r.text.split("\n").filter((l) => l.trim().length > 0);
  if (lines.length === 0) return { ...empty, source: file, samples: 0 };
  let last = null;
  try {
    const v = asRecord(JSON.parse(lines[lines.length - 1]));
    if (v !== null) {
      const t = asNum(v.t);
      last = {
        t: t ?? 0,
        loadavg: asNum(v.loadavg) ?? NOT_EVALUATED,
        cpu_stall: asNum(v.cpu_stall) ?? NOT_EVALUATED,
        mem_avail: asNum(v.mem_avail) ?? NOT_EVALUATED,
        runq: asNum(v.runq) ?? NOT_EVALUATED
      };
    }
  } catch {
    return { ...empty, source: file, samples: lines.length };
  }
  if (last === null) return { ...empty, source: file, samples: lines.length };
  return { status: "ok", source: file, samples: lines.length, last };
}
var ROUND_RECORD_SCAN_STEPS = [2 * 1024 * 1024, 8 * 1024 * 1024, 32 * 1024 * 1024];
function readJsonlTailLines(file, bytes) {
  let size;
  try {
    size = fs15.statSync(file).size;
  } catch {
    return null;
  }
  if (size === 0) return { lines: [], fromStart: true };
  const start = Math.max(0, size - bytes);
  let fd = null;
  try {
    fd = fs15.openSync(file, "r");
    const buf = Buffer.alloc(size - start);
    const n = fs15.readSync(fd, buf, 0, buf.length, start);
    const text = buf.subarray(0, n).toString("utf8");
    const lines = text.split("\n");
    if (start > 0) lines.shift();
    return { lines, fromStart: start === 0 };
  } catch {
    return null;
  } finally {
    if (fd !== null) {
      try {
        fs15.closeSync(fd);
      } catch {
      }
    }
  }
}
function readLatestRoundRecord(file, runId) {
  let present = false;
  try {
    present = fs15.statSync(file).isFile();
  } catch {
    present = false;
  }
  if (!present) return { carrier: { path: file, status: "absent" }, matched: null, record: null };
  for (const step of ROUND_RECORD_SCAN_STEPS) {
    const tail = readJsonlTailLines(file, step);
    if (tail === null) return { carrier: { path: file, status: "unreadable", error: "read failed" }, matched: null, record: null };
    for (let i = tail.lines.length - 1; i >= 0; i--) {
      const line = tail.lines[i].trim();
      if (line.length === 0) continue;
      let rec;
      try {
        rec = JSON.parse(line);
      } catch {
        continue;
      }
      const r = asRecord(rec);
      if (r === null) continue;
      const recRun = asStr(r.runId);
      if (runId !== null) {
        if (recRun === runId) return { carrier: { path: file, status: "present" }, matched: true, record: r };
        continue;
      }
      return { carrier: { path: file, status: "present" }, matched: null, record: r };
    }
    if (tail.fromStart) break;
  }
  return { carrier: { path: file, status: "present" }, matched: runId === null ? null : false, record: null };
}
function toPerFileRecords(v) {
  const arr = asArray(v);
  if (arr === null) return [];
  const out = [];
  for (const raw of arr) {
    const r = asRecord(raw);
    if (r === null) continue;
    const file = asStr(r.file);
    const durationMs = asNum(r.durationMs);
    if (file === null || durationMs === null) continue;
    const rec = { file, durationMs, passed: r.passed === true };
    const cpu = asNum(r.cpuMs);
    if (cpu !== null) rec.cpuMs = cpu;
    const mem = asNum(r.memPeakKb);
    if (mem !== null) rec.memPeakKb = mem;
    const ended = asNum(r.endedAtMs);
    if (ended !== null) rec.endedAtMs = ended;
    out.push(rec);
  }
  return out;
}
function readPlannedManifest(stateDir, runId) {
  if (runId === null) return { carrier: { path: null, status: "absent" }, count: null, source: null, files: [] };
  const file = path16.join(stateDir, `suite-planned-manifest-${runId}.log`);
  const r = readTextFile(file);
  if (r.status !== "present" || r.text === void 0) {
    return { carrier: { path: file, status: r.status, error: r.error }, count: null, source: null, files: [] };
  }
  try {
    const v = JSON.parse(r.text);
    const rec = asRecord(v);
    if (rec === null) throw new Error("not a JSON object");
    const files = (asArray(rec.files) ?? []).map((f) => asStr(asRecord(f)?.file)).filter((f) => f !== null);
    return {
      carrier: { path: file, status: "present" },
      count: asNum(rec.count),
      source: asStr(rec.source),
      files
    };
  } catch (e) {
    return { carrier: { path: file, status: "unreadable", error: errorMessage(e) }, count: null, source: null, files: [], parseError: errorMessage(e) };
  }
}
function buildPerFileReading(records, topN, readable, source) {
  if (!readable) {
    return {
      source: null,
      logReadable: false,
      count: 0,
      passed: 0,
      failed: 0,
      wall: { dist: dist([]), top: [] },
      cpu: { evaluatedFiles: 0, notEvaluatedFiles: 0, dist: dist([]), top: [] },
      memPeak: { evaluatedFiles: 0, notEvaluatedFiles: 0, maxKb: NOT_EVALUATED }
    };
  }
  const wallValues = records.map((r) => r.durationMs);
  const cpuRecords = records.filter((r) => typeof r.cpuMs === "number");
  const memRecords = records.filter((r) => typeof r.memPeakKb === "number");
  const top = [...records].sort((a, b) => b.durationMs - a.durationMs).slice(0, topN).map((r) => ({ file: r.file, durationMs: r.durationMs, passed: r.passed, cpuMs: r.cpuMs ?? NOT_EVALUATED }));
  const cpuTop = [...cpuRecords].sort((a, b) => b.cpuMs - a.cpuMs).slice(0, topN).map((r) => ({ file: r.file, cpuMs: r.cpuMs, durationMs: r.durationMs }));
  const memMax = memRecords.length === 0 ? null : Math.max(...memRecords.map((r) => r.memPeakKb));
  return {
    source,
    logReadable: true,
    count: records.length,
    passed: records.filter((r) => r.passed).length,
    failed: records.filter((r) => !r.passed).length,
    wall: { dist: dist(wallValues), top },
    cpu: {
      evaluatedFiles: cpuRecords.length,
      notEvaluatedFiles: records.length - cpuRecords.length,
      dist: dist(cpuRecords.map((r) => r.cpuMs)),
      top: cpuTop
    },
    memPeak: {
      evaluatedFiles: memRecords.length,
      notEvaluatedFiles: records.length - memRecords.length,
      maxKb: memMax === null ? NOT_EVALUATED : memMax
    }
  };
}
function deriveVerdict(state) {
  if (state === null) return { verdict: NOT_EVALUATED, reason: "state carrier missing or unparseable" };
  if (state.void === true) return { verdict: NOT_EVALUATED, reason: "void=true (certificate voided; no verdict)" };
  const raw = asStr(state.state);
  if (raw === "green") {
    if (typeof state.notEvaluated === "string" && state.notEvaluated.length > 0) {
      return { verdict: NOT_EVALUATED, reason: `state=green but notEvaluated=${state.notEvaluated} (no correctness conclusion)` };
    }
    return { verdict: "green", reason: "state=green with no void / notEvaluated marker" };
  }
  if (raw === "red") {
    const reason = asStr(state.reason);
    if (reason === null || reason === "failed" || reason === "static-check") {
      return { verdict: "red", reason: `state=red reason=${reason ?? "<absent legacy red>"}` };
    }
    return { verdict: NOT_EVALUATED, reason: `state=red reason=${reason} (no correctness conclusion; red is not a code verdict)` };
  }
  if (raw === "running") return { verdict: NOT_EVALUATED, reason: "state=running (round has not reached a verdict)" };
  return { verdict: NOT_EVALUATED, reason: `state=${raw ?? "<absent>"} is not a terminal verdict` };
}
function pidAlive(pid) {
  if (pid === null) return NOT_EVALUATED;
  if (process.platform !== "linux") return NOT_EVALUATED;
  return fs15.existsSync(`/proc/${pid}`);
}
function buildSuiteEvidenceReport(opts) {
  const root = path16.resolve(opts.root);
  const topN = opts.topN ?? 10;
  const nowMs = opts.nowMs ?? Date.now();
  const stateDir = path16.join(root, QUAY_DIR);
  const stateFile = fullSuiteStatePath(root);
  const stateRead = readSuiteState(stateFile);
  const state = stateRead.parsed ? stateRead.value : null;
  const stateEvaluated = state !== null;
  const stateRunId = state ? asStr(state.runId) : null;
  const logRead = discoverSuiteLog(stateDir, stateRunId);
  const logUsable = logRead.carrier.status === "present" && logRead.text !== null && logRead.runIdMatch !== false;
  const roundRecordFile = verificationRoundPath(root);
  const roundRead = readLatestRoundRecord(roundRecordFile, stateRunId ?? logRead.logRunId);
  const runId = stateRunId ?? logRead.logRunId;
  const roundUsable = roundRead.record !== null && roundRead.matched === true;
  const { verdict, reason: verdictReason } = deriveVerdict(state);
  const manifest = readPlannedManifest(stateDir, runId);
  const memoryPath = runId !== null ? path16.join(stateDir, `suite-memory-evidence-${runId}.json`) : null;
  const loadPath = runId !== null ? path16.join(stateDir, `suite-load-${runId}.jsonl`) : null;
  const memoryStatus = memoryPath === null ? "absent" : fs15.existsSync(memoryPath) ? "present" : "absent";
  const loadStatus = loadPath === null ? "absent" : fs15.existsSync(loadPath) ? "present" : "absent";
  let records = [];
  let perFileSource = null;
  if (logUsable && logRead.text !== null) {
    records = parsePerFileLines(logRead.text);
    perFileSource = "suite-log";
  } else if (roundUsable && roundRead.record) {
    records = toPerFileRecords(roundRead.record.perFile);
    perFileSource = "verification-round";
  }
  const perFile = buildPerFileReading(records, topN, perFileSource !== null, perFileSource);
  const round = roundUsable ? roundRead.record : null;
  const statePlanned = state ? asNum(state.plannedFiles) : null;
  const stateTerminal = state ? asNum(state.terminalFiles) : null;
  const roundPlanned = round ? asNum(round.plannedFiles) : null;
  const roundTerminal = round ? asNum(round.terminalFiles) : null;
  const plannedFiles = statePlanned ?? roundPlanned ?? manifest.count ?? NOT_EVALUATED;
  const terminalFiles = stateTerminal ?? roundTerminal ?? (perFileSource !== null ? perFile.count : NOT_EVALUATED);
  const missingCountFromState = state ? asArray(state.missingFiles)?.length ?? null : null;
  let missingFiles = NOT_EVALUATED;
  if (missingCountFromState !== null) missingFiles = missingCountFromState;
  else if (typeof plannedFiles === "number" && typeof terminalFiles === "number") missingFiles = Math.max(0, plannedFiles - terminalFiles);
  const manifestFiles = manifest.files.length > 0 ? manifest.files : [];
  const perFileSet = new Set(records.map((r) => r.file));
  const missingFileSample = manifestFiles.length > 0 && perFileSource !== null ? manifestFiles.filter((f) => !perFileSet.has(f) && !perFileSet.has(f.replace(/^.*?quay-worktrees\/[^/]+\//, ""))).slice(0, 10) : [];
  let completeness = NOT_EVALUATED;
  let completenessSource = null;
  if (typeof state?.notEvaluated === "string" && state.notEvaluated.length > 0) {
    completeness = "incomplete";
    completenessSource = `full-suite-state.json notEvaluated=${state.notEvaluated}`;
  } else if (round && (asStr(round.completeness) === "complete" || asStr(round.completeness) === "incomplete")) {
    completeness = asStr(round.completeness) === "complete" ? "complete" : "incomplete";
    completenessSource = "verification-round";
  } else if (typeof plannedFiles === "number" && typeof terminalFiles === "number") {
    completeness = terminalFiles >= plannedFiles ? "complete" : "incomplete";
    completenessSource = statePlanned !== null ? "full-suite-state.json" : manifestFiles.length > 0 ? "planned-manifest+per-file" : "per-file records";
  }
  let failures;
  const rawState = asStr(state?.state);
  if (!stateEvaluated) {
    failures = { count: NOT_EVALUATED, main: [], derived: [], unattributed: [], staticCheck: NOT_EVALUATED, notEvaluatedCheckers: NOT_EVALUATED };
  } else if (rawState === "green") {
    const main7 = toFailureRows(state?.failures, null);
    const derived = toFailureRows(state?.derived, "cascade");
    const unattributed = toFailureRows(state?.unattributed, null);
    failures = {
      count: main7.length + derived.length + unattributed.length,
      main: main7,
      derived,
      unattributed,
      staticCheck: state?.staticCheck ?? NOT_EVALUATED,
      notEvaluatedCheckers: state?.notEvaluatedCheckers ?? []
    };
  } else if (rawState === "red") {
    const main7 = toFailureRows(state?.failures, null);
    const derived = toFailureRows(state?.derived, "cascade");
    const unattributed = toFailureRows(state?.unattributed, null);
    failures = {
      count: main7.length + derived.length + unattributed.length,
      main: main7,
      derived,
      unattributed,
      staticCheck: state?.staticCheck ?? NOT_EVALUATED,
      notEvaluatedCheckers: state?.notEvaluatedCheckers ?? []
    };
  } else {
    failures = { count: NOT_EVALUATED, main: [], derived: [], unattributed: [], staticCheck: NOT_EVALUATED, notEvaluatedCheckers: NOT_EVALUATED };
  }
  const startedAt = state ? normalizeTimestamp(state.startedAt) : null;
  const finishedAt = state ? normalizeTimestamp(state.finishedAt) : null;
  const stateDuration = state ? asNum(state.durationMs) : null;
  let durationMs = stateDuration ?? NOT_EVALUATED;
  if (durationMs === NOT_EVALUATED && startedAt !== null && finishedAt !== null) {
    durationMs = Math.max(0, Date.parse(finishedAt) - Date.parse(startedAt));
  }
  const elapsedMs = startedAt === null ? NOT_EVALUATED : Math.max(0, (finishedAt !== null ? Date.parse(finishedAt) : nowMs) - Date.parse(startedAt));
  const pid = state ? asNum(state.pid) : null;
  const oom = readOomReading(stateDir, runId, state);
  const oomFinal = oom.status === "ok" ? oom : round && ("oomKill" in round || "telemetry" in round) ? {
    status: "ok",
    source: "verification-round",
    oomKill: oomFromValue(round.oomKill),
    telemetry: asStr(round.telemetry) ?? NOT_EVALUATED,
    peakBytes: asNum(round.mem_peak_mb) !== null ? asNum(round.mem_peak_mb) * 1024 * 1024 : NOT_EVALUATED,
    oom: oom.oom,
    memoryMaxBytes: oom.memoryMaxBytes
  } : oom;
  const segments = round ? {
    status: "ok",
    source: "verification-round",
    staticMs: phaseWall(round, "static"),
    mainMs: asNum(round.main_phase_ms) ?? NOT_EVALUATED,
    serialMs: asNum(round.serial_phase_ms) ?? NOT_EVALUATED,
    lowconcMs: asNum(round.lowconc_phase_ms) ?? NOT_EVALUATED,
    cpuTimeS: asNum(round.cpu_time_s) ?? NOT_EVALUATED,
    effectiveParallelism: asNum(round.effective_parallelism) ?? NOT_EVALUATED
  } : { status: NOT_EVALUATED, source: null, staticMs: NOT_EVALUATED, mainMs: NOT_EVALUATED, serialMs: NOT_EVALUATED, lowconcMs: NOT_EVALUATED, cpuTimeS: NOT_EVALUATED, effectiveParallelism: NOT_EVALUATED };
  const evaluated = stateEvaluated && (logUsable || roundUsable);
  const evaluatedReason = evaluated ? null : !stateEvaluated ? `state carrier ${stateRead.carrier.status === "absent" ? "missing" : "unreadable"}: ${stateFile}${stateRead.carrier.error ? ` (${stateRead.carrier.error})` : ""}` : `no suite log and no matching verification-round record for runId=${runId ?? "<unknown>"} under ${stateDir}${logRead.carrier.error ? ` (log: ${logRead.carrier.error})` : ""}`;
  const finalVerdict = evaluated ? verdict : NOT_EVALUATED;
  const finalVerdictReason = evaluated ? verdictReason : `${verdictReason} \u2014 \u26D4 not evaluable: ${evaluatedReason}`;
  return {
    evaluated,
    evaluatedReason,
    verdict: finalVerdict,
    verdictReason: finalVerdictReason,
    state: stateEvaluated ? rawState ?? NOT_EVALUATED : NOT_EVALUATED,
    stateReason: state ? asStr(state.reason) ?? NOT_EVALUATED : NOT_EVALUATED,
    runId: runId ?? NOT_EVALUATED,
    runner: state ? asStr(state.runner) ?? NOT_EVALUATED : NOT_EVALUATED,
    scope: state ? asStr(state.scope) ?? NOT_EVALUATED : NOT_EVALUATED,
    laneCount: state ? asNum(state.laneCount) ?? NOT_EVALUATED : NOT_EVALUATED,
    pid: pid ?? NOT_EVALUATED,
    pidAlive: pidAlive(pid),
    verifiedCommit: state ? asStr(state.verifiedCommit) ?? NOT_EVALUATED : NOT_EVALUATED,
    treeDirty: state && typeof state.treeDirty === "boolean" ? state.treeDirty : NOT_EVALUATED,
    duration: { startedAt, finishedAt, durationMs, elapsedMs },
    source: {
      root,
      stateFile: stateRead.carrier,
      suiteLog: {
        ...logRead.carrier,
        logRunId: logRead.logRunId,
        runIdMatch: logRead.runIdMatch,
        usedForThisRound: logUsable,
        truncated: logRead.truncated,
        candidates: logRead.candidates.slice(0, 5)
      },
      plannedManifest: { ...manifest.carrier, count: manifest.count, source: manifest.source },
      roundRecord: {
        ...roundRead.carrier,
        matched: roundRead.matched,
        round: round ? asNum(round.round) : null
      },
      memoryEvidence: { path: memoryPath, status: memoryStatus },
      loadSeries: { path: loadPath, status: loadStatus }
    },
    plannedFiles,
    terminalFiles,
    missingFiles,
    missingFileSample,
    completeness,
    completenessSource,
    failures,
    perFile,
    segments,
    current: {
      build: readBuildReading(root),
      lock: readLockReading(root),
      oom: oomFinal,
      load: readLoadReading(stateDir, runId)
    }
  };
}
function fmtNum(v) {
  return v === null || v === NOT_EVALUATED ? NOT_EVALUATED : String(v);
}
function fmtMs2(v) {
  if (v === NOT_EVALUATED) return NOT_EVALUATED;
  if (v < 1e3) return `${Math.round(v)}ms`;
  if (v < 6e4) return `${(v / 1e3).toFixed(1)}s`;
  const m = Math.floor(v / 6e4);
  const s = Math.round(v % 6e4 / 1e3);
  return `${m}m${s}s`;
}
function fmtDist2(d) {
  if (d.n === 0) return `n=0 ${NOT_EVALUATED}`;
  return `n=${d.n} min=${fmtMs2(d.min)} median=${fmtMs2(d.median)} p90=${fmtMs2(d.p90)} max=${fmtMs2(d.max)}`;
}
function renderReport2(r) {
  const L = [];
  L.push(`suite evidence \u2014 ${r.source.root}`);
  L.push(`verdict: ${r.verdict}   (${r.verdictReason})`);
  L.push(`state: ${r.state}${r.stateReason !== NOT_EVALUATED ? ` reason=${r.stateReason}` : ""}   runId: ${r.runId}`);
  L.push(
    `  runner=${r.runner} scope=${r.scope} laneCount=${fmtNum(r.laneCount)} pid=${fmtNum(r.pid)}${r.pidAlive === NOT_EVALUATED ? "" : ` (${r.pidAlive ? "alive" : "NOT alive"})`} started=${r.duration.startedAt ?? NOT_EVALUATED} finished=${r.duration.finishedAt ?? NOT_EVALUATED} duration=${fmtMs2(r.duration.durationMs)} elapsed=${fmtMs2(r.duration.elapsedMs)}`
  );
  if (!r.evaluated) L.push(`\u26D4 NOT EVALUATED \u2014 ${r.evaluatedReason}`);
  L.push("carriers:");
  L.push(`  state    ${r.source.stateFile.status.padEnd(10)} ${r.source.stateFile.path ?? "-"}`);
  L.push(
    `  log      ${r.source.suiteLog.status.padEnd(10)} ${r.source.suiteLog.path ?? "-"}  runIdMatch=${r.source.suiteLog.runIdMatch === null ? NOT_EVALUATED : String(r.source.suiteLog.runIdMatch)}${r.source.suiteLog.usedForThisRound ? "" : " (NOT this round \u2014 not used)"}${r.source.suiteLog.truncated ? " (TAIL ONLY)" : ""}`
  );
  L.push(
    `  round    ${r.source.roundRecord.status.padEnd(10)} ${r.source.roundRecord.path ?? "-"}  matched=${r.source.roundRecord.matched === null ? NOT_EVALUATED : String(r.source.roundRecord.matched)} round=${fmtNum(r.source.roundRecord.round)}`
  );
  L.push(
    `  manifest ${r.source.plannedManifest.status.padEnd(10)} ${r.source.plannedManifest.path ?? "-"}  count=${fmtNum(r.source.plannedManifest.count)}`
  );
  L.push(`  memory   ${r.source.memoryEvidence.status.padEnd(10)} ${r.source.memoryEvidence.path ?? "-"}`);
  L.push(`  load     ${r.source.loadSeries.status.padEnd(10)} ${r.source.loadSeries.path ?? "-"}`);
  L.push("");
  L.push(
    `segments: static=${fmtMs2(r.segments.staticMs)} serial=${fmtMs2(r.segments.serialMs)} lowconc=${fmtMs2(r.segments.lowconcMs)} main=${fmtMs2(r.segments.mainMs)}  cpu=${fmtNum(r.segments.cpuTimeS)}s parallelism=${fmtNum(r.segments.effectiveParallelism)}`
  );
  L.push(
    `completeness: ${r.completeness}  planned=${fmtNum(r.plannedFiles)} terminal=${fmtNum(r.terminalFiles)} missing=${fmtNum(r.missingFiles)}${r.completenessSource ? `  (${r.completenessSource})` : ""}`
  );
  if (r.missingFileSample.length > 0) L.push(`  sample missing: ${r.missingFileSample.join(", ")}`);
  L.push("");
  if (r.failures.count === NOT_EVALUATED) {
    L.push(`failures: ${NOT_EVALUATED}`);
  } else if (r.failures.count === 0) {
    L.push("failures: 0");
  } else {
    L.push(`failures: ${r.failures.count}  (main ${r.failures.main.length} / derived ${r.failures.derived.length} / unattributed ${r.failures.unattributed.length})`);
    for (const f of [...r.failures.main, ...r.failures.derived, ...r.failures.unattributed].slice(0, 20)) {
      L.push(`  ${f.file ?? "<no file>"}: ${f.line}${f.staticCheck ? "  [static-check]" : ""}${f.derived ? `  [${f.derived}]` : ""}`);
    }
  }
  L.push("");
  L.push(
    `per-file (${r.perFile.logReadable ? `${r.perFile.count} records, ${r.perFile.passed} passed / ${r.perFile.failed} failed; source=${r.perFile.source}` : NOT_EVALUATED})`
  );
  L.push(`  wall  ${fmtDist2(r.perFile.wall.dist)}`);
  for (const t of r.perFile.wall.top) L.push(`    ${fmtMs2(t.durationMs).padStart(8)}  ${t.passed ? "ok  " : "FAIL"}  ${t.file}`);
  L.push(
    `  cpu   ${fmtDist2(r.perFile.cpu.dist)}  (no cpu_ms on ${r.perFile.cpu.notEvaluatedFiles} file(s) \u2014 ${NOT_EVALUATED}, not 0)`
  );
  for (const t of r.perFile.cpu.top) L.push(`    ${fmtMs2(t.cpuMs).padStart(8)}  ${t.file}`);
  L.push("");
  L.push("current:");
  L.push(
    `  build ${r.current.build.status}${r.current.build.missing.length > 0 ? ` missing=[${r.current.build.missing.join(",")}]` : ""}${r.current.build.stale.length > 0 ? ` stale=[${r.current.build.stale.join(",")}]` : ""}`
  );
  L.push(`  lock  ${fmtNum(r.current.lock.held)}/${fmtNum(r.current.lock.slots)} slot(s) held`);
  L.push(
    `  oom   oomKill=${fmtNum(r.current.oom.oomKill)} oom=${fmtNum(r.current.oom.oom)} peak=${fmtNum(r.current.oom.peakBytes)}B limit=${fmtNum(r.current.oom.memoryMaxBytes)}B${r.current.oom.source ? `  (${r.current.oom.source})` : ""}`
  );
  if (r.current.load.last) {
    const l = r.current.load.last;
    L.push(
      `  load  loadavg=${fmtNum(l.loadavg)} runq=${fmtNum(l.runq)} cpu_stall=${fmtNum(l.cpu_stall)} mem_avail=${fmtNum(l.mem_avail)}MB  samples=${fmtNum(r.current.load.samples)}`
    );
  } else {
    L.push(`  load  ${NOT_EVALUATED}`);
  }
  return L.join("\n");
}
var USAGE = `suite-evidence-report.ts \u2014 one read-only diagnostic reading of the latest full-suite round.

Usage:
  node --experimental-strip-types plugin/scripts/suite-evidence-report.ts [--root <workspace>] [--json] [--top <N>] [--help]

  --root <dir>   workspace root (default: cwd); reads <dir>/.quay/* carriers
  --json         print the machine-readable reading
  --top <N>      top-N slowest files by wall-clock and by CPU (default 10)
  --help, -h     this help

Exit codes:
  0  evaluated   \u2014 state carrier + suite log both read
  3  NOT EVALUATED \u2014 state missing/corrupt, or no readable suite log for the round
  2  usage error`;
function fail(message) {
  process.stderr.write(`suite-evidence-report: ${message}
${USAGE}
`);
  return 2;
}
function main6(argv) {
  if (argv.includes("--help") || argv.includes("-h")) {
    process.stdout.write(`${USAGE}
`);
    return 0;
  }
  const known = /* @__PURE__ */ new Set(["--root", "--json", "--top"]);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!known.has(a)) return fail(`unknown argument '${a}'`);
    if (a === "--root" || a === "--top") {
      const v = argv[i + 1];
      if (v === void 0 || v.startsWith("--")) return fail(`missing value for ${a}`);
      i++;
    }
  }
  const root = path16.resolve(flagValue(argv, "--root") ?? process.cwd());
  const topRaw = flagValue(argv, "--top");
  let topN = 10;
  if (topRaw !== void 0) {
    const n = Number(topRaw);
    if (!Number.isInteger(n) || n < 1) return fail(`invalid --top '${topRaw}' (must be a positive integer)`);
    topN = n;
  }
  const report = buildSuiteEvidenceReport({ root, topN });
  process.stdout.write(`${argv.includes("--json") ? JSON.stringify(report, null, 2) : renderReport2(report)}
`);
  return report.evaluated ? 0 : 3;
}
if (isDirectEntry(import.meta, void 0, "suite-evidence-report")) process.exit(main6(process.argv.slice(2)));
export {
  NOT_EVALUATED,
  PREBUILT_DIST_BUNDLES,
  PREBUILT_DIST_SOURCE_DIRS,
  buildPerFileReading,
  buildSuiteEvidenceReport,
  deriveVerdict,
  discoverSuiteLog,
  main6 as main,
  normalizeTimestamp,
  readBuildReading,
  readJsonCarrier,
  readLatestRoundRecord,
  readLoadReading,
  readLockReading,
  readLogRunId,
  readOomReading,
  readPlannedManifest,
  readSuiteState,
  renderReport2 as renderReport,
  toPerFileRecords
};
