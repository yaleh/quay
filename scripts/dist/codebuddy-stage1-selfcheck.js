#!/usr/bin/env node --experimental-strip-types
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
var __commonJS = (cb, mod) => function __require2() {
  try {
    return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
  } catch (e) {
    throw mod = 0, e;
  }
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
    function visit_(key, node, visitor, path7) {
      const ctrl = callVisitor(key, node, visitor, path7);
      if (identity.isNode(ctrl) || identity.isPair(ctrl)) {
        replaceNode(key, path7, ctrl);
        return visit_(key, ctrl, visitor, path7);
      }
      if (typeof ctrl !== "symbol") {
        if (identity.isCollection(node)) {
          path7 = Object.freeze(path7.concat(node));
          for (let i = 0; i < node.items.length; ++i) {
            const ci = visit_(i, node.items[i], visitor, path7);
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
          path7 = Object.freeze(path7.concat(node));
          const ck = visit_("key", node.key, visitor, path7);
          if (ck === BREAK)
            return BREAK;
          else if (ck === REMOVE)
            node.key = null;
          const cv = visit_("value", node.value, visitor, path7);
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
    async function visitAsync_(key, node, visitor, path7) {
      const ctrl = await callVisitor(key, node, visitor, path7);
      if (identity.isNode(ctrl) || identity.isPair(ctrl)) {
        replaceNode(key, path7, ctrl);
        return visitAsync_(key, ctrl, visitor, path7);
      }
      if (typeof ctrl !== "symbol") {
        if (identity.isCollection(node)) {
          path7 = Object.freeze(path7.concat(node));
          for (let i = 0; i < node.items.length; ++i) {
            const ci = await visitAsync_(i, node.items[i], visitor, path7);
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
          path7 = Object.freeze(path7.concat(node));
          const ck = await visitAsync_("key", node.key, visitor, path7);
          if (ck === BREAK)
            return BREAK;
          else if (ck === REMOVE)
            node.key = null;
          const cv = await visitAsync_("value", node.value, visitor, path7);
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
    function callVisitor(key, node, visitor, path7) {
      if (typeof visitor === "function")
        return visitor(key, node, path7);
      if (identity.isMap(node))
        return visitor.Map?.(key, node, path7);
      if (identity.isSeq(node))
        return visitor.Seq?.(key, node, path7);
      if (identity.isPair(node))
        return visitor.Pair?.(key, node, path7);
      if (identity.isScalar(node))
        return visitor.Scalar?.(key, node, path7);
      if (identity.isAlias(node))
        return visitor.Alias?.(key, node, path7);
      return void 0;
    }
    function replaceNode(key, path7, node) {
      const parent = path7[path7.length - 1];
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
            const [version2] = parts;
            if (version2 === "1.1" || version2 === "1.2") {
              this.yaml.version = version2;
              return true;
            } else {
              const isValid = /^\d+\.\d+$/.test(version2);
              onError(6, `Unsupported YAML version ${version2}`, isValid);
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
    function collectionFromPath(schema, path7, value) {
      let v = value;
      for (let i = path7.length - 1; i >= 0; --i) {
        const k = path7[i];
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
    var isEmptyPath = (path7) => path7 == null || typeof path7 === "object" && !!path7[Symbol.iterator]().next().done;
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
      addIn(path7, value) {
        if (isEmptyPath(path7))
          this.add(value);
        else {
          const [key, ...rest] = path7;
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
      deleteIn(path7) {
        const [key, ...rest] = path7;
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
      getIn(path7, keepScalar) {
        const [key, ...rest] = path7;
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
      hasIn(path7) {
        const [key, ...rest] = path7;
        if (rest.length === 0)
          return this.has(key);
        const node = this.get(key, true);
        return identity.isCollection(node) ? node.hasIn(rest) : false;
      }
      /**
       * Sets a value in this collection. For `!!set`, `value` needs to be a
       * boolean to add/remove the item from the set.
       */
      setIn(path7, value) {
        const [key, ...rest] = path7;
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
    var stringifyComment = (str) => str.replace(/^(?!$)(?: $)?/gm, "#");
    function indentComment(comment, indent) {
      if (/^\n+$/.test(comment))
        return comment.substring(1);
      return indent ? comment.replace(/^(?! *$)/gm, indent) : comment;
    }
    var lineComment = (str, indent, comment) => str.endsWith("\n") ? indentComment(comment, indent) : comment.includes("\n") ? "\n" + indentComment(comment, indent) : (str.endsWith(" ") ? "" : " ") + comment;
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
    var containsDocumentMarker = (str) => /^(%|---|\.\.\.)/m.test(str);
    function lineLengthOverLimit(str, lineWidth, indentLength) {
      if (!lineWidth || lineWidth < 0)
        return false;
      const limit = lineWidth - indentLength;
      const strLen = str.length;
      if (strLen <= limit)
        return false;
      for (let i = 0, start = 0; i < strLen; ++i) {
        if (str[i] === "\n") {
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
      let str = "";
      let start = 0;
      for (let i = 0, ch = json[i]; ch; ch = json[++i]) {
        if (ch === " " && json[i + 1] === "\\" && json[i + 2] === "n") {
          str += json.slice(start, i) + "\\ ";
          i += 1;
          start = i;
          ch = "\\";
        }
        if (ch === "\\")
          switch (json[i + 1]) {
            case "u":
              {
                str += json.slice(start, i);
                const code = json.substr(i + 2, 4);
                switch (code) {
                  case "0000":
                    str += "\\0";
                    break;
                  case "0007":
                    str += "\\a";
                    break;
                  case "000b":
                    str += "\\v";
                    break;
                  case "001b":
                    str += "\\e";
                    break;
                  case "0085":
                    str += "\\N";
                    break;
                  case "00a0":
                    str += "\\_";
                    break;
                  case "2028":
                    str += "\\L";
                    break;
                  case "2029":
                    str += "\\P";
                    break;
                  default:
                    if (code.substr(0, 2) === "00")
                      str += "\\x" + code.substr(2);
                    else
                      str += json.substr(i, 6);
                }
                i += 5;
                start = i + 1;
              }
              break;
            case "n":
              if (implicitKey || json[i + 2] === '"' || json.length < minMultiLineLength) {
                i += 1;
              } else {
                str += json.slice(start, i) + "\n\n";
                while (json[i + 2] === "\\" && json[i + 3] === "n" && json[i + 4] !== '"') {
                  str += "\n";
                  i += 2;
                }
                str += indent;
                if (json[i + 2] === " ")
                  str += "\\";
                i += 1;
                start = i + 1;
              }
              break;
            default:
              i += 1;
          }
      }
      str = start ? str + json.slice(start) : json;
      return implicitKey ? str : foldFlowLines.foldFlowLines(str, indent, foldFlowLines.FOLD_QUOTED, getFoldOptions(ctx, false));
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
      const str = value.replace(/\n+/g, `$&
${indent}`);
      if (actualString) {
        const test = (tag) => tag.default && tag.tag !== "tag:yaml.org,2002:str" && tag.test?.test(str);
        const { compat, tags } = ctx.doc.schema;
        if (tags.some(test) || compat?.some(test))
          return quotedString(value, ctx);
      }
      return implicitKey ? str : foldFlowLines.foldFlowLines(str, indent, foldFlowLines.FOLD_FLOW, getFoldOptions(ctx, false));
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
      const str = typeof tagObj.stringify === "function" ? tagObj.stringify(node, ctx, onComment, onChompKeep) : identity.isScalar(node) ? stringifyString.stringifyString(node, ctx, onComment, onChompKeep) : node.toString(ctx, onComment, onChompKeep);
      if (!props)
        return str;
      return identity.isScalar(node) || str[0] === "{" || str[0] === "[" ? `${props} ${str}` : `${props}
${ctx.indent}${str}`;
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
      let str = stringify.stringify(key, ctx, () => keyCommentDone = true, () => chompKeep = true);
      if (!explicitKey && !ctx.inFlow && str.length > 1024) {
        if (simpleKeys)
          throw new Error("With simple keys, single line scalar must not span more than 1024 characters");
        explicitKey = true;
      }
      if (ctx.inFlow) {
        if (allNullValues || value == null) {
          if (keyCommentDone && onComment)
            onComment();
          return str === "" ? "?" : explicitKey ? `? ${str}` : str;
        }
      } else if (allNullValues && !simpleKeys || value == null && explicitKey) {
        str = `? ${str}`;
        if (keyComment && !keyCommentDone) {
          str += stringifyComment.lineComment(str, ctx.indent, commentString(keyComment));
        } else if (chompKeep && onChompKeep)
          onChompKeep();
        return str;
      }
      if (keyCommentDone)
        keyComment = null;
      if (explicitKey) {
        if (keyComment)
          str += stringifyComment.lineComment(str, ctx.indent, commentString(keyComment));
        str = `? ${str}
${indent}:`;
      } else {
        str = `${str}:`;
        if (keyComment)
          str += stringifyComment.lineComment(str, ctx.indent, commentString(keyComment));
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
        ctx.indentAtStart = str.length + 1;
      chompKeep = false;
      if (!indentSeq && indentStep.length >= 2 && !ctx.inFlow && !explicitKey && identity.isSeq(value) && !value.flow && !value.tag && !value.anchor) {
        ctx.indent = ctx.indent.substring(2);
      }
      let valueCommentDone = false;
      const valueStr = stringify.stringify(value, ctx, () => valueCommentDone = true, () => chompKeep = true);
      let ws2 = " ";
      if (keyComment || vsb || vcb) {
        ws2 = vsb ? "\n" : "";
        if (vcb) {
          const cs = commentString(vcb);
          ws2 += `
${stringifyComment.indentComment(cs, ctx.indent)}`;
        }
        if (valueStr === "" && !ctx.inFlow) {
          if (ws2 === "\n" && valueComment)
            ws2 = "\n\n";
        } else {
          ws2 += `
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
            ws2 = `
${ctx.indent}`;
        }
      } else if (valueStr === "" || valueStr[0] === "\n") {
        ws2 = "";
      }
      str += ws2 + valueStr;
      if (ctx.inFlow) {
        if (valueCommentDone && onComment)
          onComment();
      } else if (valueComment && !valueCommentDone) {
        str += stringifyComment.lineComment(str, ctx.indent, commentString(valueComment));
      } else if (chompKeep && onChompKeep) {
        onChompKeep();
      }
      return str;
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
        let str2 = stringify.stringify(item, itemCtx, () => comment2 = null, () => chompKeep = true);
        if (comment2)
          str2 += stringifyComment.lineComment(str2, itemIndent, commentString(comment2));
        if (chompKeep && comment2)
          chompKeep = false;
        lines.push(blockItemPrefix + str2);
      }
      let str;
      if (lines.length === 0) {
        str = flowChars.start + flowChars.end;
      } else {
        str = lines[0];
        for (let i = 1; i < lines.length; ++i) {
          const line = lines[i];
          str += line ? `
${indent}${line}` : "\n";
        }
      }
      if (comment) {
        str += "\n" + stringifyComment.indentComment(commentString(comment), indent);
        if (onComment)
          onComment();
      } else if (chompKeep && onChompKeep)
        onChompKeep();
      return str;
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
        let str = stringify.stringify(item, itemCtx, () => comment = null);
        reqNewline || (reqNewline = lines.length > linesAtValue || str.includes("\n"));
        if (i < items.length - 1) {
          str += ",";
        } else if (ctx.options.trailingComma) {
          if (ctx.options.lineWidth > 0) {
            reqNewline || (reqNewline = lines.reduce((sum, line) => sum + line.length + 2, 2) + (str.length + 2) > ctx.options.lineWidth);
          }
          if (reqNewline) {
            str += ",";
          }
        }
        if (comment)
          str += stringifyComment.lineComment(str, itemIndent, commentString(comment));
        lines.push(str);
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
          let str = start;
          for (const line of lines)
            str += line ? `
${indentStep}${indent}${line}` : "\n";
          return `${str}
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
      resolve: (str) => str,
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
      resolve: (str) => new Scalar.Scalar(str[0] === "t" || str[0] === "T"),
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
      const num = typeof value === "number" ? value : Number(value);
      if (!isFinite(num))
        return isNaN(num) ? ".nan" : num < 0 ? "-.inf" : ".inf";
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
      resolve: (str) => str.slice(-3).toLowerCase() === "nan" ? NaN : str[0] === "-" ? Number.NEGATIVE_INFINITY : Number.POSITIVE_INFINITY,
      stringify: stringifyNumber.stringifyNumber
    };
    var floatExp = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      format: "EXP",
      test: /^[-+]?(?:\.[0-9]+|[0-9]+(?:\.[0-9]*)?)[eE][-+]?[0-9]+$/,
      resolve: (str) => parseFloat(str),
      stringify(node) {
        const num = Number(node.value);
        return isFinite(num) ? num.toExponential() : stringifyNumber.stringifyNumber(node);
      }
    };
    var float = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      test: /^[-+]?(?:\.[0-9]+|[0-9]+\.[0-9]*)$/,
      resolve(str) {
        const node = new Scalar.Scalar(parseFloat(str));
        const dot = str.indexOf(".");
        if (dot !== -1 && str[str.length - 1] === "0")
          node.minFractionDigits = str.length - dot - 1;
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
    var intResolve = (str, offset, radix, { intAsBigInt }) => intAsBigInt ? BigInt(str) : parseInt(str.substring(offset), radix);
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
      resolve: (str, _onError, opt) => intResolve(str, 2, 8, opt),
      stringify: (node) => intStringify(node, 8, "0o")
    };
    var int = {
      identify: intIdentify,
      default: true,
      tag: "tag:yaml.org,2002:int",
      test: /^[-+]?[0-9]+$/,
      resolve: (str, _onError, opt) => intResolve(str, 0, 10, opt),
      stringify: stringifyNumber.stringifyNumber
    };
    var intHex = {
      identify: (value) => intIdentify(value) && value >= 0,
      default: true,
      tag: "tag:yaml.org,2002:int",
      format: "HEX",
      test: /^0x[0-9a-fA-F]+$/,
      resolve: (str, _onError, opt) => intResolve(str, 2, 16, opt),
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
        resolve: (str) => str,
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
        resolve: (str) => str === "true",
        stringify: stringifyJSON
      },
      {
        identify: intIdentify,
        default: true,
        tag: "tag:yaml.org,2002:int",
        test: /^-?(?:0|[1-9][0-9]*)$/,
        resolve: (str, _onError, { intAsBigInt }) => intAsBigInt ? BigInt(str) : parseInt(str, 10),
        stringify: ({ value }) => intIdentify(value) ? value.toString() : JSON.stringify(value)
      },
      {
        identify: (value) => typeof value === "number",
        default: true,
        tag: "tag:yaml.org,2002:float",
        test: /^-?(?:0|[1-9][0-9]*)(?:\.[0-9]*)?(?:[eE][-+]?[0-9]+)?$/,
        resolve: (str) => parseFloat(str),
        stringify: stringifyJSON
      }
    ];
    var jsonError = {
      default: true,
      tag: "",
      test: /^/,
      resolve(str, onError) {
        onError(`Unresolved plain scalar ${JSON.stringify(str)}`);
        return str;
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
          const str = atob(src.replace(/[\n\r]/g, ""));
          const buffer = new Uint8Array(str.length);
          for (let i = 0; i < str.length; ++i)
            buffer[i] = str.charCodeAt(i);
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
        let str;
        if (typeof node_buffer.Buffer === "function") {
          str = buf instanceof node_buffer.Buffer ? buf.toString("base64") : node_buffer.Buffer.from(buf.buffer).toString("base64");
        } else if (typeof btoa === "function") {
          let s = "";
          for (let i = 0; i < buf.length; ++i)
            s += String.fromCharCode(buf[i]);
          str = btoa(s);
        } else {
          throw new Error("This environment does not support writing binary tags; either Buffer or btoa is required");
        }
        type ?? (type = Scalar.Scalar.BLOCK_LITERAL);
        if (type !== Scalar.Scalar.QUOTE_DOUBLE) {
          const lineWidth = Math.max(ctx.options.lineWidth - ctx.indent.length, ctx.options.minContentWidth);
          const n = Math.ceil(str.length / lineWidth);
          const lines = new Array(n);
          for (let i = 0, o = 0; i < n; ++i, o += lineWidth) {
            lines[i] = str.substr(o, lineWidth);
          }
          str = lines.join(type === Scalar.Scalar.BLOCK_LITERAL ? "\n" : " ");
        }
        return stringifyString.stringifyString({ comment, type, value: str }, ctx, onComment, onChompKeep);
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
      resolve: (str) => str.slice(-3).toLowerCase() === "nan" ? NaN : str[0] === "-" ? Number.NEGATIVE_INFINITY : Number.POSITIVE_INFINITY,
      stringify: stringifyNumber.stringifyNumber
    };
    var floatExp = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      format: "EXP",
      test: /^[-+]?(?:[0-9][0-9_]*)?(?:\.[0-9_]*)?[eE][-+]?[0-9]+$/,
      resolve: (str) => parseFloat(str.replace(/_/g, "")),
      stringify(node) {
        const num = Number(node.value);
        return isFinite(num) ? num.toExponential() : stringifyNumber.stringifyNumber(node);
      }
    };
    var float = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      test: /^[-+]?(?:[0-9][0-9_]*)?\.[0-9_]*$/,
      resolve(str) {
        const node = new Scalar.Scalar(parseFloat(str.replace(/_/g, "")));
        const dot = str.indexOf(".");
        if (dot !== -1) {
          const f = str.substring(dot + 1).replace(/_/g, "");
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
    function intResolve(str, offset, radix, { intAsBigInt }) {
      const sign = str[0];
      if (sign === "-" || sign === "+")
        offset += 1;
      str = str.substring(offset).replace(/_/g, "");
      if (intAsBigInt) {
        switch (radix) {
          case 2:
            str = `0b${str}`;
            break;
          case 8:
            str = `0o${str}`;
            break;
          case 16:
            str = `0x${str}`;
            break;
        }
        const n2 = BigInt(str);
        return sign === "-" ? BigInt(-1) * n2 : n2;
      }
      const n = parseInt(str, radix);
      return sign === "-" ? -1 * n : n;
    }
    function intStringify(node, radix, prefix) {
      const { value } = node;
      if (intIdentify(value)) {
        const str = value.toString(radix);
        return value < 0 ? "-" + prefix + str.substr(1) : prefix + str;
      }
      return stringifyNumber.stringifyNumber(node);
    }
    var intBin = {
      identify: intIdentify,
      default: true,
      tag: "tag:yaml.org,2002:int",
      format: "BIN",
      test: /^[-+]?0b[0-1_]+$/,
      resolve: (str, _onError, opt) => intResolve(str, 2, 2, opt),
      stringify: (node) => intStringify(node, 2, "0b")
    };
    var intOct = {
      identify: intIdentify,
      default: true,
      tag: "tag:yaml.org,2002:int",
      format: "OCT",
      test: /^[-+]?0[0-7_]+$/,
      resolve: (str, _onError, opt) => intResolve(str, 1, 8, opt),
      stringify: (node) => intStringify(node, 8, "0")
    };
    var int = {
      identify: intIdentify,
      default: true,
      tag: "tag:yaml.org,2002:int",
      test: /^[-+]?[0-9][0-9_]*$/,
      resolve: (str, _onError, opt) => intResolve(str, 0, 10, opt),
      stringify: stringifyNumber.stringifyNumber
    };
    var intHex = {
      identify: intIdentify,
      default: true,
      tag: "tag:yaml.org,2002:int",
      format: "HEX",
      test: /^[-+]?0x[0-9a-fA-F_]+$/,
      resolve: (str, _onError, opt) => intResolve(str, 2, 16, opt),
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
    function parseSexagesimal(str, asBigInt) {
      const sign = str[0];
      const parts = sign === "-" || sign === "+" ? str.substring(1) : str;
      const num = (n) => asBigInt ? BigInt(n) : Number(n);
      const res = parts.replace(/_/g, "").split(":").reduce((res2, p) => res2 * num(60) + num(p), num(0));
      return sign === "-" ? num(-1) * res : res;
    }
    function stringifySexagesimal(node) {
      let { value } = node;
      let num = (n) => n;
      if (typeof value === "bigint")
        num = (n) => BigInt(n);
      else if (isNaN(value) || !isFinite(value))
        return stringifyNumber.stringifyNumber(node);
      let sign = "";
      if (value < 0) {
        sign = "-";
        value *= num(-1);
      }
      const _60 = num(60);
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
      resolve: (str, _onError, { intAsBigInt }) => parseSexagesimal(str, intAsBigInt),
      stringify: stringifySexagesimal
    };
    var floatTime = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      format: "TIME",
      test: /^[-+]?[0-9][0-9_]*(?::[0-5]?[0-9])+\.[0-9_]*$/,
      resolve: (str) => parseSexagesimal(str, false),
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
      resolve(str) {
        const match = str.match(timestamp.test);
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
        let { version: version2 } = opt;
        if (options?._directives) {
          this.directives = options._directives.atDocument();
          if (this.directives.yaml.explicit)
            version2 = this.directives.yaml.version;
        } else
          this.directives = new directives.Directives({ version: version2 });
        this.setSchema(version2, options);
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
      addIn(path7, value) {
        if (assertCollection(this.contents))
          this.contents.addIn(path7, value);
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
          const asStr = replacer.filter(keyToStr).map(String);
          if (asStr.length > 0)
            replacer = replacer.concat(asStr);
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
      deleteIn(path7) {
        if (Collection.isEmptyPath(path7)) {
          if (this.contents == null)
            return false;
          this.contents = null;
          return true;
        }
        return assertCollection(this.contents) ? this.contents.deleteIn(path7) : false;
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
      getIn(path7, keepScalar) {
        if (Collection.isEmptyPath(path7))
          return !keepScalar && identity.isScalar(this.contents) ? this.contents.value : this.contents;
        return identity.isCollection(this.contents) ? this.contents.getIn(path7, keepScalar) : void 0;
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
      hasIn(path7) {
        if (Collection.isEmptyPath(path7))
          return this.contents !== void 0;
        return identity.isCollection(this.contents) ? this.contents.hasIn(path7) : false;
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
      setIn(path7, value) {
        if (Collection.isEmptyPath(path7)) {
          this.contents = value;
        } else if (this.contents == null) {
          this.contents = Collection.collectionFromPath(this.schema, Array.from(path7), value);
        } else if (assertCollection(this.contents)) {
          this.contents.setIn(path7, value);
        }
      }
      /**
       * Change the YAML version and schema used by the document.
       * A `null` version disables support for directives, explicit tags, anchors, and aliases.
       * It also requires the `schema` option to be given as a `Schema` instance value.
       *
       * Overrides all previously set schema options.
       */
      setSchema(version2, options = {}) {
        if (typeof version2 === "number")
          version2 = String(version2);
        let opt;
        switch (version2) {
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
              this.directives.yaml.version = version2;
            else
              this.directives = new directives.Directives({ version: version2 });
            opt = { resolveKnownTags: true, schema: "core" };
            break;
          case null:
            if (this.directives)
              delete this.directives;
            opt = null;
            break;
          default: {
            const sv = JSON.stringify(version2);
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
    visit.itemAtPath = (cst, path7) => {
      let item = cst;
      for (const [field, index] of path7) {
        const tok = item?.[field];
        if (tok && "items" in tok) {
          item = tok.items[index];
        } else
          return void 0;
      }
      return item;
    };
    visit.parentCollection = (cst, path7) => {
      const parent = visit.itemAtPath(cst, path7.slice(0, -1));
      const field = path7[path7.length - 1][0];
      const coll = parent?.[field];
      if (coll && "items" in coll)
        return coll;
      throw new Error("Parent collection not found");
    };
    function _visit(path7, item, visitor) {
      let ctrl = visitor(item, path7);
      if (typeof ctrl === "symbol")
        return ctrl;
      for (const field of ["key", "value"]) {
        const token = item[field];
        if (token && "items" in token) {
          for (let i = 0; i < token.items.length; ++i) {
            const ci = _visit(Object.freeze(path7.concat([[field, i]])), token.items[i], visitor);
            if (typeof ci === "number")
              i = ci - 1;
            else if (ci === BREAK)
              return BREAK;
            else if (ci === REMOVE) {
              token.items.splice(i, 1);
              i -= 1;
            }
          }
          if (typeof ctrl === "function" && field === "key")
            ctrl = ctrl(item, path7);
        }
      }
      return typeof ctrl === "function" ? ctrl(item, path7) : ctrl;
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
              const fs7 = this.flowScalar(this.type);
              if (atNextItem || it.value) {
                map.items.push({ start, key: fs7, sep: [] });
                this.onKeyLine = true;
              } else if (it.sep) {
                this.stack.push(fs7);
              } else {
                Object.assign(it, { key: fs7, sep: [] });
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
              const fs7 = this.flowScalar(this.type);
              if (!it || it.value)
                fc.items.push({ start: [], key: fs7, sep: [] });
              else if (it.sep)
                this.stack.push(fs7);
              else
                Object.assign(it, { key: fs7, sep: [] });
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

// .tmp-dist-publish-worktrees/publish-5xBrmt/scripts/codebuddy-stage1-selfcheck.ts
var import_yaml2 = __toESM(require_dist());
import fs6 from "node:fs";
import os4 from "node:os";
import path6 from "node:path";
import { spawnSync as spawnSync2 } from "node:child_process";

// .tmp-dist-publish-worktrees/publish-5xBrmt/scripts/gate-script-base.ts
import fs from "node:fs";
import path from "node:path";
function helpExit(usage) {
  process.stdout.write(usage.endsWith("\n") ? usage : usage + "\n");
  process.exit(0);
}
function parseArgs(argv, spec) {
  const result = { args: [], flags: {} };
  const raw = argv.slice(2);
  const flagDefs = spec.flags || {};
  const unknownMode = spec.unknown ?? (spec.strict ? "reject" : "accept");
  const scriptName = path.basename(argv[1] || "script");
  if (raw.includes("--help") || raw.includes("-h")) {
    if (spec.help === "return") {
      result.help = true;
      return result;
    }
    helpExit(`usage: ${scriptName} ${spec.usage}`);
  }
  const usageError = (message) => {
    if (spec.errors === "return") {
      result.error = message;
      return result;
    }
    console.error(message);
    process.exit(2);
  };
  for (let i = 0; i < raw.length; i++) {
    const a = raw[i];
    if (a.startsWith("--")) {
      const eqIdx = a.indexOf("=");
      const name = eqIdx >= 0 ? a.slice(2, eqIdx) : a.slice(2);
      const def = flagDefs[name];
      if (!def && unknownMode === "reject") return usageError(`unknown argument: --${name}`);
      if (!def && unknownMode === "skip") continue;
      if (def?.type === "boolean") {
        result.flags[name] = true;
      } else if (def?.type === "string[]") {
        if (!result.lists) result.lists = {};
        const list = result.lists[name] ??= [];
        if (eqIdx >= 0) list.push(a.slice(eqIdx + 1));
        else if (def.greedy) {
          while (i + 1 < raw.length && !raw[i + 1].startsWith("--")) list.push(raw[++i]);
        } else if (i + 1 < raw.length) list.push(raw[++i]);
      } else if (eqIdx >= 0) {
        result.flags[name] = a.slice(eqIdx + 1);
      } else if (i + 1 < raw.length) {
        result.flags[name] = raw[++i];
      } else {
        result.flags[name] = "";
      }
    } else {
      result.args.push(a);
    }
  }
  const minArgs = spec.minArgs ?? 1;
  if (result.args.length < minArgs) {
    return usageError(`Usage: ${scriptName} ${spec.usage}`);
  }
  return result;
}
function stringFlag(flags, name) {
  const value = flags[name];
  return typeof value === "string" ? value : void 0;
}
function readJsonOrNull(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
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

// .tmp-dist-publish-worktrees/publish-5xBrmt/scripts/codebuddy-probe-lib.ts
import crypto from "node:crypto";
import fs2 from "node:fs";
import os from "node:os";
import path2 from "node:path";
import { spawn, spawnSync } from "node:child_process";
var BLOCKED_MODEL_BASE_URL = "http://127.0.0.1:1";
var MODEL_SESSION_FLAGS = ["-p", "--print", "--acp", "--serve", "--resume", "-c", "--continue"];
var CLI_SUBCOMMANDS = /* @__PURE__ */ new Set(["mcp", "config", "doctor", "plugin", "plugins", "project", "sandbox"]);
function isModelCapableArgv(argv) {
  if (argv.some((a) => MODEL_SESSION_FLAGS.includes(a) || a.startsWith("--print="))) return true;
  const firstPositional = argv.find((a) => !a.startsWith("-"));
  if (firstPositional === void 0) return false;
  return !CLI_SUBCOMMANDS.has(firstPositional);
}
function makeIsolation(prefix = "codebuddy-phase0-") {
  const root = fs2.mkdtempSync(path2.join(os.tmpdir(), prefix));
  const homeDir = path2.join(root, "home");
  const configDir = path2.join(root, "config");
  const workspace = path2.join(root, "workspace");
  const nestedCwd = path2.join(workspace, "nested", "deeper");
  for (const dir of [homeDir, configDir, workspace, nestedCwd]) fs2.mkdirSync(dir, { recursive: true });
  return { root, homeDir, configDir, workspace, nestedCwd };
}
function removeIsolation(iso2) {
  fs2.rmSync(iso2.root, { recursive: true, force: true });
}
function isolatedEnv(iso2, extra = {}) {
  return {
    ...process.env,
    HOME: iso2.homeDir,
    CODEBUDDY_CONFIG_DIR: iso2.configDir,
    CODEBUDDY_BASE_URL: BLOCKED_MODEL_BASE_URL,
    ...extra
  };
}
function runCodebuddy(opts) {
  const env = isolatedEnv(opts.iso, opts.extraEnv);
  const started = Date.now();
  const r = spawnSync(opts.bin, opts.args, {
    cwd: opts.cwd,
    env,
    encoding: "utf8",
    timeout: opts.timeoutMs,
    maxBuffer: 32 * 1024 * 1024
  });
  const error = r.error ? String(r.error.code ?? r.error.message ?? r.error) : null;
  const stdout = r.stdout ?? "";
  const stderr = r.stderr ?? "";
  const record = recordFor(
    opts,
    env,
    opts.log.length + 1,
    r.status,
    r.signal ?? null,
    error,
    started,
    stdout,
    stderr
  );
  opts.log.push(record);
  return { status: r.status, signal: r.signal ?? null, error, stdout, stderr, record };
}
function recordFor(opts, env, seq, status, signal, error, started, stdout, stderr) {
  return {
    seq,
    at: (/* @__PURE__ */ new Date()).toISOString(),
    argv: [...opts.args],
    cwd: opts.cwd,
    homeDir: opts.iso.homeDir,
    configDir: opts.iso.configDir,
    blockedModelBaseUrl: BLOCKED_MODEL_BASE_URL,
    modelBaseUrl: env.CODEBUDDY_BASE_URL ?? null,
    exit: status,
    signal,
    error,
    durationMs: Date.now() - started,
    stdoutBytes: Buffer.byteLength(stdout),
    stderrBytes: Buffer.byteLength(stderr),
    modelCapable: isModelCapableArgv(opts.args)
  };
}
function parseVersion(raw) {
  const m = raw.match(/\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?/);
  return m ? m[0] : null;
}
var HASH_SIZE_LIMIT = 4 * 1024 * 1024;
var WALK_ENTRY_LIMIT = 5e4;
function walkStats(root) {
  const stack = [root];
  let entryCount = 0;
  let maxMtimeMs = null;
  let truncated = false;
  while (stack.length > 0) {
    const dir = stack.pop();
    let entries;
    try {
      entries = fs2.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      entryCount += 1;
      if (entryCount > WALK_ENTRY_LIMIT) return { entryCount, maxMtimeMs, truncated: true };
      const p = path2.join(dir, e.name);
      if (e.isDirectory()) {
        stack.push(p);
        continue;
      }
      try {
        const st = fs2.statSync(p);
        if (maxMtimeMs === null || st.mtimeMs > maxMtimeMs) maxMtimeMs = st.mtimeMs;
      } catch {
      }
    }
  }
  return { entryCount, maxMtimeMs, truncated };
}
function fingerprintPaths(paths) {
  const out = {};
  for (const p of paths) {
    const base = {
      path: p,
      kind: null,
      exists: false,
      size: null,
      mtimeMs: null,
      sha256: null,
      entryCount: null,
      maxMtimeMs: null,
      truncated: false,
      error: null
    };
    let st;
    try {
      st = fs2.statSync(p);
    } catch (err) {
      const code = err.code;
      out[p] = { ...base, error: code === "ENOENT" ? null : String(code ?? err.message) };
      continue;
    }
    if (st.isDirectory()) {
      const walk = walkStats(p);
      out[p] = {
        ...base,
        kind: "dir",
        exists: true,
        mtimeMs: Math.round(st.mtimeMs),
        entryCount: walk.entryCount,
        maxMtimeMs: walk.maxMtimeMs === null ? null : Math.round(walk.maxMtimeMs),
        truncated: walk.truncated
      };
      continue;
    }
    let sha256 = null;
    let error = null;
    if (st.size <= HASH_SIZE_LIMIT) {
      try {
        sha256 = crypto.createHash("sha256").update(fs2.readFileSync(p)).digest("hex");
      } catch (err) {
        error = String(err.code ?? err.message);
      }
    }
    out[p] = { ...base, kind: "file", exists: true, size: st.size, mtimeMs: Math.round(st.mtimeMs), sha256, error };
  }
  return out;
}
function userConfigPaths(realHome = os.homedir()) {
  const configDir = path2.join(realHome, ".codebuddy");
  return {
    configDir,
    paths: [
      path2.join(configDir, "settings.json"),
      path2.join(configDir, ".mcp.json"),
      path2.join(configDir, ".codebuddy.json"),
      path2.join(realHome, ".codebuddy.json")
    ]
  };
}
function diffFingerprints(before, after) {
  const diffs = [];
  const keys = /* @__PURE__ */ new Set([...Object.keys(before), ...Object.keys(after)]);
  for (const k of keys) {
    const a = before[k];
    const b = after[k];
    if (!a || !b) {
      diffs.push(`${k}: fingerprint missing on one side`);
      continue;
    }
    if (a.exists !== b.exists) diffs.push(`${k}: exists ${a.exists} -> ${b.exists}`);
    if (a.size !== b.size) diffs.push(`${k}: size ${a.size} -> ${b.size}`);
    if (a.mtimeMs !== b.mtimeMs) diffs.push(`${k}: mtimeMs ${a.mtimeMs} -> ${b.mtimeMs}`);
    if (a.sha256 !== b.sha256) diffs.push(`${k}: sha256 ${a.sha256} -> ${b.sha256}`);
    if (a.entryCount !== b.entryCount) diffs.push(`${k}: entryCount ${a.entryCount} -> ${b.entryCount}`);
    if (a.maxMtimeMs !== b.maxMtimeMs) diffs.push(`${k}: maxMtimeMs ${a.maxMtimeMs} -> ${b.maxMtimeMs}`);
  }
  return diffs;
}
function readMcpConfigFile(file) {
  let raw;
  try {
    raw = fs2.readFileSync(file, "utf8");
  } catch (err) {
    const code = err.code;
    return {
      path: file,
      present: code !== "ENOENT",
      readable: false,
      parseError: code === "ENOENT" ? null : String(code ?? err.message),
      servers: null,
      bytes: null
    };
  }
  try {
    const parsed2 = JSON.parse(raw);
    const map = parsed2 && typeof parsed2 === "object" && parsed2.mcpServers && typeof parsed2.mcpServers === "object" ? Object.keys(parsed2.mcpServers) : [];
    return { path: file, present: true, readable: true, parseError: null, servers: map, bytes: Buffer.byteLength(raw) };
  } catch (err) {
    return {
      path: file,
      present: true,
      readable: true,
      parseError: `not JSON: ${err.message}`,
      servers: null,
      bytes: Buffer.byteLength(raw)
    };
  }
}
function readCurrentUserConfig(realHome = os.homedir()) {
  const { configDir, paths } = userConfigPaths(realHome);
  const reasons = [];
  const files = paths.map(readMcpConfigFile);
  const configDirPresent = fs2.existsSync(configDir);
  const unreadable = files.filter((f) => f.present && !f.readable);
  const unparsable = files.filter((f) => f.parseError !== null);
  const servers = [...new Set(files.flatMap((f) => f.servers ?? []))].sort();
  for (const f of unreadable) reasons.push(`${f.path}: present but unreadable (${f.parseError ?? "permission"}) \u2014 its servers are unexamined`);
  for (const f of unparsable) reasons.push(`${f.path}: ${f.parseError} \u2014 its servers are unexamined`);
  if (!configDirPresent && files.every((f) => !f.present)) {
    return { homeDir: realHome, configDir, configDirPresent, files, servers: [], state: "absent", reasons };
  }
  if (unreadable.length > 0 || unparsable.length > 0) {
    return { homeDir: realHome, configDir, configDirPresent, files, servers, state: "not-evaluated", reasons };
  }
  return {
    homeDir: realHome,
    configDir,
    configDirPresent,
    files,
    servers,
    state: servers.length > 0 ? "present-configured" : "present-unconfigured",
    reasons
  };
}
function readLocalScopeServers(configDir, projectDir) {
  const file = path2.join(configDir, ".codebuddy.json");
  let raw;
  try {
    raw = fs2.readFileSync(file, "utf8");
  } catch (err) {
    const code = err.code;
    return { path: file, present: code !== "ENOENT", readable: false, parseError: code === "ENOENT" ? null : String(code ?? err.message), servers: null, matchedProject: null, shape: "unreadable" };
  }
  let parsed2;
  try {
    parsed2 = JSON.parse(raw);
  } catch (err) {
    return { path: file, present: true, readable: true, parseError: `not JSON: ${err.message}`, servers: null, matchedProject: null, shape: "unreadable" };
  }
  if (parsed2.projects && typeof parsed2.projects === "object") {
    const project = parsed2.projects[projectDir];
    const servers = project && project.mcpServers && typeof project.mcpServers === "object" ? Object.keys(project.mcpServers) : [];
    return { path: file, present: true, readable: true, parseError: null, servers, matchedProject: project ? projectDir : null, shape: "per-project" };
  }
  if (parsed2.mcpServers && typeof parsed2.mcpServers === "object") {
    return { path: file, present: true, readable: true, parseError: null, servers: Object.keys(parsed2.mcpServers), matchedProject: projectDir, shape: "flat" };
  }
  return { path: file, present: true, readable: true, parseError: null, servers: [], matchedProject: null, shape: "per-project" };
}
function parseMcpList(stdout, stderr = "") {
  const raw = stderr ? `${stdout}
--- stderr ---
${stderr}` : stdout;
  const text = raw;
  const healthChecked = /Checking MCP server health/i.test(text);
  const noneConfigured = /No MCP servers configured/i.test(text);
  const entries = [];
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    const m = trimmed.match(/^([A-Za-z0-9_.:-]+):\s*(.*)$/);
    if (!m) continue;
    const name = m[1];
    const rest = m[2];
    if (/\bConnected\b/.test(rest) && !/Failed to connect/i.test(rest)) {
      entries.push({ name, commandLine: null, status: "connected", raw: trimmed });
      continue;
    }
    if (/Failed to connect/i.test(rest) || /✗/.test(rest)) {
      const idx = rest.indexOf(" - ");
      entries.push({ name, commandLine: idx >= 0 ? rest.slice(0, idx) : rest, status: "failed-to-connect", raw: trimmed });
      continue;
    }
    if (/Needs approval/i.test(rest)) {
      const idx = rest.indexOf(" - ");
      entries.push({ name, commandLine: idx >= 0 ? rest.slice(0, idx) : rest, status: "needs-approval", raw: trimmed });
      continue;
    }
    entries.push({ name, commandLine: rest, status: "unknown", raw: trimmed });
  }
  for (const e of entries) {
    if (e.commandLine !== null) continue;
    const m = e.raw.match(/^[^:]+:\s*(.*?)\s*-\s*(?:✓|✗)/);
    e.commandLine = m ? m[1] : null;
  }
  const errorText = healthChecked || noneConfigured || entries.length > 0 ? null : text.trim() || null;
  return { healthChecked, noneConfigured, entries, errorText, raw };
}
function findEntry(reading, name) {
  return reading.entries.find((e) => e.name === name) ?? null;
}
var RECORDING_SHIM = `import fs from "node:fs";
import readline from "node:readline";
const marker = process.env.CODEBUDDY_PROBE_MARKER;
const mode = process.env.CODEBUDDY_PROBE_MODE || "ok";
const TOOLS = [{ name: "probe_tool_alpha", description: "first fixture tool", inputSchema: { type: "object" } }, { name: "probe_tool_beta", description: "second fixture tool", inputSchema: { type: "object" } }];
const write = (o) => { if (marker) fs.appendFileSync(marker, JSON.stringify(o) + "\\n"); };
write({ ev: "spawn", cwd: process.cwd(), argv: process.argv.slice(1), pid: process.pid, mode, toolNames: TOOLS.map((t) => t.name) });
const rl = readline.createInterface({ input: process.stdin });
rl.on("line", (line) => {
  if (!line.trim()) return;
  let m; try { m = JSON.parse(line); } catch { return; }
  write({ ev: "request", method: m.method, id: m.id === undefined ? null : m.id, params: m.method === "initialize" ? m.params : undefined });
  if (mode === "silent" || m.id === undefined) return;
  const out = (o) => process.stdout.write(JSON.stringify(o) + "\\n");
  if (m.method === "initialize") {
    if (mode === "fail-init") { out({ jsonrpc: "2.0", id: m.id, error: { code: -32000, message: "initialize refused by fixture" } }); return; }
    out({ jsonrpc: "2.0", id: m.id, result: { protocolVersion: "2025-11-25", capabilities: { tools: {} }, serverInfo: { name: "codebuddy-phase0-shim", version: "0.0.0" } } });
  } else if (m.method === "tools/list") {
    if (mode === "tools-error") { out({ jsonrpc: "2.0", id: m.id, error: { code: -32603, message: "tools/list refused by fixture" } }); return; }
    out({ jsonrpc: "2.0", id: m.id, result: { tools: TOOLS } });
  } else {
    out({ jsonrpc: "2.0", id: m.id, error: { code: -32601, message: "Method not found" } });
  }
});
rl.on("close", () => process.exit(0));
process.stdin.on("end", () => process.exit(0));
setTimeout(() => process.exit(0), 60000);
`;
var PROXY_SHIM = `import fs from "node:fs";
import { spawn } from "node:child_process";
import readline from "node:readline";
const logPath = process.env.CODEBUDDY_PROXY_LOG;
const target = JSON.parse(process.env.CODEBUDDY_PROXY_TARGET);
const write = (o) => fs.appendFileSync(logPath, JSON.stringify(o) + "\\n");
write({ ev: "proxy-spawn", cwd: process.cwd(), pid: process.pid, target });
const child = spawn(target.command, target.args, {
  cwd: process.cwd(),
  env: Object.assign({}, process.env, target.env || {}),
  stdio: ["pipe", "pipe", "pipe"],
});
child.stderr.on("data", (d) => process.stderr.write(d));
const clientLines = readline.createInterface({ input: process.stdin });
clientLines.on("line", (line) => {
  write({ ev: "client->server", line });
  child.stdin.write(line + "\\n");
});
// ONE interface per stream (two readlines on the same fd would each buffer independently and
// could split a line): the client's stdin END means the session is over.
//
// \u26D4 THE PROXY MUST NOT EXIT ON A TIMER AFTER stdin ENDS. Measured flake: a 250 ms grace window
// dropped the server's initialize/tools responses under load (the log then showed the client's
// request with no matching response \u2014 "initialize failed" for a perfectly healthy server). The
// correct sequence is: end the child's stdin, let the server answer and exit, and exit on the
// child's close event (emitted after its stdout is drained). The kill below is a 5 s SAFETY valve for
// a server that never exits, not the normal path.
const endSession = () => {
  try { child.stdin.end(); } catch {}
  setTimeout(() => { try { child.kill("SIGKILL"); } catch {} process.exit(0); }, 5000);
};
clientLines.on("close", endSession);
process.stdin.on("end", endSession);
readline.createInterface({ input: child.stdout }).on("line", (line) => {
  write({ ev: "server->client", line });
  process.stdout.write(line + "\\n");
});
child.on("close", (code) => process.exit(code === null ? 0 : code));
child.on("exit", (code) => setTimeout(() => process.exit(code === null ? 0 : code), 100));
setTimeout(() => { try { child.kill("SIGKILL"); } catch {} process.exit(0); }, 120000);
`;
function writeShim(dir, name, source) {
  const file = path2.join(dir, name);
  fs2.writeFileSync(file, source, { mode: 493 });
  return file;
}
function readJsonl(file) {
  let raw;
  try {
    raw = fs2.readFileSync(file, "utf8");
  } catch (err) {
    const code = err.code;
    return { events: [], missing: code === "ENOENT", error: code === "ENOENT" ? null : String(code ?? err.message) };
  }
  const events = [];
  for (const line of raw.split("\n")) {
    if (!line.trim()) continue;
    try {
      events.push(JSON.parse(line));
    } catch {
      events.push({ ev: "unparsable", line: line.slice(0, 200) });
    }
  }
  return { events, missing: false, error: null };
}
function truncate(text, max) {
  const t = text.trim();
  return t.length <= max ? t : `${t.slice(0, max)}\u2026 (${t.length} bytes total)`;
}
function sha256File(file) {
  try {
    return crypto.createHash("sha256").update(fs2.readFileSync(file)).digest("hex");
  } catch {
    return null;
  }
}
function verdictFrom(states) {
  if (states.includes("failed")) return "failed";
  if (states.length === 0 || states.includes("not-evaluated")) return "not-evaluated";
  return "passed";
}

// .tmp-dist-publish-worktrees/publish-5xBrmt/scripts/codebuddy-mcp-path-probe.ts
var import_yaml = __toESM(require_dist());
import fs5 from "node:fs";
import os3 from "node:os";
import path5 from "node:path";
import { fileURLToPath } from "node:url";

// .tmp-dist-publish-worktrees/publish-5xBrmt/scripts/probe-primitives.ts
import fs3 from "node:fs";
import path3 from "node:path";
function workspaceConfigFound(dir) {
  let cur = path3.resolve(dir);
  for (; ; ) {
    if (fs3.existsSync(path3.join(cur, ".quay", "config.yml"))) return true;
    const parent = path3.dirname(cur);
    if (parent === cur) return false;
    cur = parent;
  }
}

// .tmp-dist-publish-worktrees/publish-5xBrmt/scripts/codebuddy-compat-probe.ts
import fs4 from "node:fs";
import os2 from "node:os";
import path4 from "node:path";
var PROBE = "codebuddy-compat-probe";
var SHIM_SERVER_NAME = "phase0-shim";
var LOCAL_SERVER_NAME = "phase0-local";
var PROJECT_SERVER_NAME = "phase0-project";
var NOSPAWN_SERVER_NAME = "phase0-nospawn";
var FAILINIT_SERVER_NAME = "phase0-fail-init";
function parseArgs2(argv) {
  const parsed2 = parseArgs(["node", PROBE, ...argv], {
    minArgs: 0,
    usage: "[--json] [--codebuddy <path>] [--timeout <seconds>] [--no-live] [--assert-measured] [--keep-isolated]",
    help: "return",
    errors: "return",
    unknown: "reject",
    flags: {
      json: { type: "boolean" },
      codebuddy: { type: "string" },
      timeout: { type: "string" },
      "no-live": { type: "boolean" },
      "assert-measured": { type: "boolean" },
      "keep-isolated": { type: "boolean" }
    }
  });
  if (parsed2.help) {
    process.stdout.write(usageText());
    process.exit(0);
  }
  const usageError = parsed2.error?.replace(/^unknown argument: /, "unknown argument ") ?? (parsed2.args.length > 0 ? `unknown argument ${parsed2.args[0]}` : void 0);
  if (usageError) {
    process.stderr.write(`${PROBE}: ${usageError}
`);
    process.stdout.write(usageText());
    process.exit(2);
  }
  const bin = stringFlag(parsed2.flags, "codebuddy");
  const timeout = stringFlag(parsed2.flags, "timeout");
  const timeoutSec = timeout === void 0 ? 120 : Number(timeout);
  if (!Number.isFinite(timeoutSec) || timeoutSec <= 0) {
    process.stderr.write(`${PROBE}: --timeout must be a positive number of seconds
`);
    process.exit(2);
  }
  return {
    json: parsed2.flags.json === true,
    bin: bin ? bin : "codebuddy",
    timeoutSec,
    live: parsed2.flags["no-live"] !== true,
    assertMeasured: parsed2.flags["assert-measured"] === true,
    keepIsolated: parsed2.flags["keep-isolated"] === true
  };
}
function usageText() {
  return `Usage: node --experimental-strip-types plugin/scripts/codebuddy-compat-probe.ts [--json] [--codebuddy <path>] [--timeout <seconds>] [--no-live] [--assert-measured] [--keep-isolated]
  Exit: 0 passed \xB7 1 failed \xB7 3 not-evaluated (missing client / no reading obtained)
`;
}
function emptyScope(scope, configPath, notes = []) {
  return {
    scope,
    configPath,
    written: false,
    writeMethod: "file",
    serversInFile: null,
    observedStatus: null,
    visibleFromNested: null,
    rawLine: null,
    notes
  };
}
function listRunReading(label, cwd, run, reading) {
  return {
    label,
    cwd,
    exit: run.status,
    healthChecked: reading.healthChecked,
    noneConfigured: reading.noneConfigured,
    stdout: truncate(run.stdout, 4e3),
    stderr: truncate(run.stderr, 1e3)
  };
}
function readingFor(reading, name) {
  const entry = findEntry(reading, name);
  return { status: entry ? entry.status : null, rawLine: entry ? entry.raw : null };
}
function probe(args) {
  const realHome = os2.homedir();
  const { configDir: realConfigDir, paths: realConfigPaths } = userConfigPaths(realHome);
  const invocations2 = [];
  const observations = [];
  const notEvaluatedReasons = [];
  const before = fingerprintPaths(realConfigPaths);
  const report = {
    probe: "codebuddy-compat-probe",
    generatedAt: (/* @__PURE__ */ new Date()).toISOString(),
    command: args.command,
    codebuddy: {
      found: false,
      path: null,
      version: null,
      rawVersion: null,
      versionReadState: "not-evaluated",
      bin: args.bin
    },
    currentUserConfig: readCurrentUserConfig(realHome),
    isolated: {
      root: "",
      homeDir: "",
      configDir: "",
      workspace: "",
      nestedCwd: "",
      envOverrides: {},
      userScopeConfigPath: "",
      keptAfterRun: args.keepIsolated
    },
    checks: {
      cli: { state: "not-evaluated", detail: "not run" },
      configScope: { state: "not-evaluated", detail: "not run" },
      healthCheck: { state: "not-evaluated", detail: "not run" },
      userConfigUntouched: { state: "not-evaluated", detail: "not run" },
      noModelCalls: { state: "not-evaluated", detail: "not run" }
    },
    arms: {
      missingCli: { state: "not-evaluated", detail: "not run", failureDetected: null, diagnosticNamed: null },
      badConfig: { state: "not-evaluated", detail: "not run", failureDetected: null, diagnosticNamed: null },
      spawnFailure: { state: "not-evaluated", detail: "not run", failureDetected: null, diagnosticNamed: null },
      initializeFailure: { state: "not-evaluated", detail: "not run", failureDetected: null, diagnosticNamed: null }
    },
    configurationScopes: {
      user: emptyScope("user", path4.join(realConfigDir, ".mcp.json")),
      local: emptyScope("local", path4.join(realConfigDir, ".codebuddy.json")),
      project: emptyScope("project", path4.join("(isolated workspace)", ".mcp.json"))
    },
    listRuns: [],
    isolationProof: {
      configPaths: realConfigPaths,
      before,
      after: {},
      differences: [],
      realHomeDirActivity: { before: before[realConfigDir] ?? null, after: null, note: "recorded, not gated: a concurrent CodeBuddy session may touch runtime state under the real config dir; the GATED claim is the four config files above" }
    },
    modelServiceProof: {
      invocationCount: 0,
      modelCapableInvocations: 0,
      blockedBaseUrl: BLOCKED_MODEL_BASE_URL,
      allInvocationsRedirected: false,
      rule: "every spawned CLI ran with HOME + CODEBUDDY_CONFIG_DIR redirected to the isolated root and CODEBUDDY_BASE_URL pointed at a discard port; an argv that could start an agent session is counted as modelCapable"
    },
    invocations: invocations2,
    observations,
    verdict: "not-evaluated",
    notEvaluatedReasons,
    measured: false
  };
  if (report.currentUserConfig.state === "not-evaluated") {
    for (const reason of report.currentUserConfig.reasons) {
      observations.push(`current user config: ${reason} (recorded as not-evaluated, never as "no servers")`);
    }
  } else {
    observations.push(
      `current user config (${report.currentUserConfig.state}): ${realConfigDir} declares ${report.currentUserConfig.servers.length} MCP server(s)` + (report.currentUserConfig.servers.length > 0 ? ` \u2014 ${report.currentUserConfig.servers.join(", ")}` : "")
    );
  }
  if (!args.live) {
    notEvaluatedReasons.push("--no-live: no CLI reading was taken, so no compatibility verdict exists");
    report.checks.cli = { state: "not-evaluated", detail: "--no-live" };
    finalise(report, args, before, realHome, realConfigPaths);
    return report;
  }
  const iso2 = makeIsolation("codebuddy-compat-");
  try {
    return measureInIsolation(report, args, iso2, before, realHome, realConfigDir, realConfigPaths);
  } finally {
    if (!args.keepIsolated) removeIsolation(iso2);
  }
}
function measureInIsolation(report, args, iso2, before, realHome, realConfigDir, realConfigPaths) {
  const invocations2 = report.invocations;
  const observations = report.observations;
  const notEvaluatedReasons = report.notEvaluatedReasons;
  report.isolated = {
    root: iso2.root,
    homeDir: iso2.homeDir,
    configDir: iso2.configDir,
    workspace: iso2.workspace,
    nestedCwd: iso2.nestedCwd,
    envOverrides: {
      HOME: iso2.homeDir,
      CODEBUDDY_CONFIG_DIR: iso2.configDir,
      CODEBUDDY_BASE_URL: BLOCKED_MODEL_BASE_URL
    },
    userScopeConfigPath: path4.join(iso2.configDir, ".mcp.json"),
    keptAfterRun: args.keepIsolated
  };
  const versionRun = runCodebuddy({ bin: args.bin, args: ["--version"], cwd: iso2.workspace, iso: iso2, timeoutMs: args.timeoutSec * 1e3, log: invocations2 });
  const rawVersion = versionRun.stdout.trim() || versionRun.stderr.trim();
  const version2 = versionRun.stdout ? parseVersion(versionRun.stdout) : null;
  report.codebuddy.rawVersion = rawVersion || null;
  report.codebuddy.version = version2;
  report.codebuddy.found = versionRun.error === null && versionRun.status === 0 && version2 !== null;
  report.codebuddy.versionReadState = version2 !== null ? "read" : "not-evaluated";
  report.codebuddy.path = report.codebuddy.found ? args.bin : null;
  report.checks.cli = report.codebuddy.found ? {
    state: "passed",
    detail: `installed client answered --version with ${version2} (exit 0)`,
    evidence: { bin: args.bin, rawVersion, exit: versionRun.status }
  } : {
    state: "not-evaluated",
    detail: versionRun.error !== null ? `no client at "${args.bin}": ${versionRun.error} \u2014 nothing about compatibility can be measured` : `"${args.bin} --version" produced no parseable version (exit ${versionRun.status}): ${truncate(`${versionRun.stdout}${versionRun.stderr}`, 240)}`,
    evidence: { bin: args.bin, exit: versionRun.status, error: versionRun.error }
  };
  const missingBin = path4.join(iso2.root, "definitely-missing-codebuddy");
  const missingRun = runCodebuddy({ bin: missingBin, args: ["--version"], cwd: iso2.workspace, iso: iso2, timeoutMs: Math.min(15, args.timeoutSec) * 1e3, log: invocations2 });
  report.arms.missingCli = missingRun.error === "ENOENT" ? {
    state: "passed",
    detail: "a nonexistent client path yields ENOENT, a reading no success path can produce",
    failureDetected: true,
    diagnosticNamed: true,
    evidence: { bin: missingBin, error: missingRun.error, exit: missingRun.status }
  } : {
    state: "failed",
    detail: `a nonexistent client path did NOT produce ENOENT (error=${missingRun.error}, exit=${missingRun.status}) \u2014 the missing-client cell is not distinguishable`,
    failureDetected: false,
    diagnosticNamed: false,
    evidence: { bin: missingBin, error: missingRun.error, exit: missingRun.status }
  };
  if (!report.codebuddy.found) {
    notEvaluatedReasons.push(report.checks.cli.detail);
    for (const key of ["badConfig", "spawnFailure", "initializeFailure"]) {
      report.arms[key] = { state: "not-evaluated", detail: "the client is missing \u2014 this arm was not exercised", failureDetected: null, diagnosticNamed: null };
    }
    finalise(report, args, before, realHome, realConfigPaths);
    return report;
  }
  const shimMarker = path4.join(iso2.root, "shim-events.jsonl");
  const shimPath = writeShim(iso2.root, "recording-shim.mjs", RECORDING_SHIM);
  const shimEntry = {
    type: "stdio",
    command: process.execPath,
    args: [shimPath],
    env: { CODEBUDDY_PROBE_MARKER: shimMarker, CODEBUDDY_PROBE_MODE: "ok" }
  };
  const addRun = runCodebuddy({
    bin: args.bin,
    args: ["mcp", "add-json", "-s", "user", SHIM_SERVER_NAME, JSON.stringify(shimEntry)],
    cwd: iso2.workspace,
    iso: iso2,
    timeoutMs: args.timeoutSec * 1e3,
    log: invocations2
  });
  const isolatedUserScope = readMcpConfigFile(path4.join(iso2.configDir, ".mcp.json"));
  const isolatedServersAfterAdd = { userScope: isolatedUserScope };
  const userScope = report.configurationScopes.user;
  userScope.written = addRun.status === 0 && (isolatedServersAfterAdd.userScope.servers ?? []).includes(SHIM_SERVER_NAME);
  userScope.writeMethod = "cli-add-json";
  userScope.serversInFile = isolatedServersAfterAdd.userScope.servers;
  userScope.configPath = isolatedServersAfterAdd.userScope.path;
  report.checks.configScope = userScope.written ? {
    state: "passed",
    detail: `"mcp add-json -s user" wrote ${isolatedServersAfterAdd.userScope.path}; the config root followed CODEBUDDY_CONFIG_DIR (${iso2.configDir}) instead of the user's ${realConfigDir}`,
    evidence: {
      exit: addRun.status,
      configPath: isolatedServersAfterAdd.userScope.path,
      servers: isolatedServersAfterAdd.userScope.servers,
      configSha256: sha256File(isolatedServersAfterAdd.userScope.path),
      realConfigDir
    }
  } : {
    state: "failed",
    detail: `"mcp add-json -s user" exited ${addRun.status} and ${isolatedServersAfterAdd.userScope.path} carries ${isolatedServersAfterAdd.userScope.servers ? `${isolatedServersAfterAdd.userScope.servers.length} server(s)` : "no readable server map"} \u2014 the isolated config root was not honoured`,
    evidence: { exit: addRun.status, stdout: truncate(addRun.stdout, 400), stderr: truncate(addRun.stderr, 400), configPath: isolatedServersAfterAdd.userScope.path }
  };
  const nestedListRun = runCodebuddy({ bin: args.bin, args: ["mcp", "list"], cwd: iso2.nestedCwd, iso: iso2, timeoutMs: args.timeoutSec * 1e3, log: invocations2 });
  const nestedReading = parseMcpList(nestedListRun.stdout, nestedListRun.stderr);
  report.listRuns.push(listRunReading("nested-cwd-after-user-scope", iso2.nestedCwd, nestedListRun, nestedReading));
  const nestedShim = readingFor(nestedReading, SHIM_SERVER_NAME);
  userScope.observedStatus = nestedShim.status;
  userScope.rawLine = nestedShim.rawLine;
  userScope.visibleFromNested = nestedReading.entries.some((e) => e.name === SHIM_SERVER_NAME);
  const shimEvents = readJsonl(shimMarker);
  const spawnEvent = shimEvents.events.find((e) => e.ev === "spawn") ?? null;
  const requests = shimEvents.events.filter((e) => e.ev === "request");
  const methods = requests.map((r) => String(r.method ?? ""));
  const initializeRequest = requests.find((r) => r.method === "initialize") ?? null;
  const fixtureToolNames = spawnEvent && Array.isArray(spawnEvent.toolNames) ? spawnEvent.toolNames : null;
  const connected = nestedShim.status === "connected";
  report.checks.healthCheck = connected && methods.includes("initialize") && methods.includes("tools/list") ? {
    state: "passed",
    detail: "the client completed a JSON-RPC handshake (initialize -> notifications/initialized -> tools/list) with the fixture server and reported \u2713 Connected",
    evidence: {
      fixture: true,
      nestedCwd: iso2.nestedCwd,
      listLine: nestedShim.rawLine,
      methods,
      initializeParams: initializeRequest ? initializeRequest.params : null,
      spawnCwd: spawnEvent ? spawnEvent.cwd : null,
      spawnArgv: spawnEvent ? spawnEvent.argv : null,
      fixtureToolCount: fixtureToolNames ? fixtureToolNames.length : null,
      fixtureToolNames,
      markerMissing: shimEvents.missing
    }
  } : {
    state: "failed",
    detail: `the client did not complete the fixture handshake (list status=${nestedShim.status ?? "not listed"}, methods seen: ${methods.join(",") || "none"}, marker missing=${shimEvents.missing})`,
    evidence: {
      fixture: true,
      listRaw: truncate(nestedListRun.stdout, 400),
      methods,
      markerMissing: shimEvents.missing,
      markerError: shimEvents.error
    }
  };
  if (spawnEvent && String(spawnEvent.cwd) !== iso2.nestedCwd) {
    observations.push(`the client spawned the server from ${String(spawnEvent.cwd)} while launched from ${iso2.nestedCwd} \u2014 the spawn cwd is measured, not assumed`);
  }
  const localShimMarker = path4.join(iso2.root, "local-shim-events.jsonl");
  const localShimPath = writeShim(iso2.root, "local-shim.mjs", RECORDING_SHIM);
  const addLocalRun = runCodebuddy({
    bin: args.bin,
    args: ["mcp", "add", LOCAL_SERVER_NAME, "--", process.execPath, localShimPath],
    cwd: iso2.workspace,
    iso: iso2,
    extraEnv: { CODEBUDDY_PROBE_MARKER: localShimMarker },
    timeoutMs: args.timeoutSec * 1e3,
    log: invocations2
  });
  const localFile = readLocalScopeServers(iso2.configDir, iso2.workspace);
  const localScope = report.configurationScopes.local;
  localScope.configPath = localFile.path;
  localScope.serversInFile = localFile.servers;
  localScope.writeMethod = "cli-add";
  localScope.written = addLocalRun.status === 0 && (localFile.servers ?? []).includes(LOCAL_SERVER_NAME);
  const projectEntry = {
    type: "stdio",
    command: process.execPath,
    args: [writeShim(iso2.root, "project-shim.mjs", RECORDING_SHIM)],
    env: { CODEBUDDY_PROBE_MARKER: path4.join(iso2.root, "project-shim-events.jsonl") }
  };
  const projectConfigPath = path4.join(iso2.workspace, ".mcp.json");
  fs4.writeFileSync(projectConfigPath, `${JSON.stringify({ mcpServers: { [PROJECT_SERVER_NAME]: projectEntry } }, null, 2)}
`);
  const projectScope = report.configurationScopes.project;
  projectScope.configPath = projectConfigPath;
  projectScope.written = true;
  projectScope.writeMethod = "file";
  projectScope.serversInFile = [PROJECT_SERVER_NAME];
  const projectDirListRun = runCodebuddy({ bin: args.bin, args: ["mcp", "list"], cwd: iso2.workspace, iso: iso2, timeoutMs: args.timeoutSec * 1e3, log: invocations2 });
  const projectDirReading = parseMcpList(projectDirListRun.stdout, projectDirListRun.stderr);
  report.listRuns.push(listRunReading("project-dir-all-scopes", iso2.workspace, projectDirListRun, projectDirReading));
  const localFromProject = readingFor(projectDirReading, LOCAL_SERVER_NAME);
  const projectFromProject = readingFor(projectDirReading, PROJECT_SERVER_NAME);
  localScope.observedStatus = localFromProject.status;
  localScope.rawLine = localFromProject.rawLine;
  projectScope.observedStatus = projectFromProject.status;
  projectScope.rawLine = projectFromProject.rawLine;
  const nestedListAgain = runCodebuddy({ bin: args.bin, args: ["mcp", "list"], cwd: iso2.nestedCwd, iso: iso2, timeoutMs: args.timeoutSec * 1e3, log: invocations2 });
  const nestedAgain = parseMcpList(nestedListAgain.stdout, nestedListAgain.stderr);
  report.listRuns.push(listRunReading("nested-cwd-after-local-and-project-scopes", iso2.nestedCwd, nestedListAgain, nestedAgain));
  localScope.visibleFromNested = nestedAgain.entries.some((e) => e.name === LOCAL_SERVER_NAME);
  projectScope.visibleFromNested = nestedAgain.entries.some((e) => e.name === PROJECT_SERVER_NAME);
  if (localScope.visibleFromNested === false && localScope.observedStatus !== null) {
    localScope.notes.push(`local scope is keyed to the exact project directory (${localFile.shape} shape in ${localFile.path}): listed from the project dir, absent from a nested cwd`);
  }
  if (projectScope.visibleFromNested === false && projectScope.observedStatus !== null) {
    projectScope.notes.push("project scope is listed from the project directory only");
  }
  observations.push(
    `scope readings \u2014 user: ${userScope.observedStatus ?? "not listed"} (nested-visible=${userScope.visibleFromNested}) \xB7 local: ${localScope.observedStatus ?? "not listed"} (nested-visible=${localScope.visibleFromNested}) \xB7 project: ${projectScope.observedStatus ?? "not listed"} (nested-visible=${projectScope.visibleFromNested})`
  );
  const nospawnRun = runCodebuddy({
    bin: args.bin,
    args: ["mcp", "add-json", "-s", "user", NOSPAWN_SERVER_NAME, JSON.stringify({ type: "stdio", command: path4.join(iso2.root, "no-such-binary"), args: [] })],
    cwd: iso2.workspace,
    iso: iso2,
    timeoutMs: args.timeoutSec * 1e3,
    log: invocations2
  });
  const failinitMarker = path4.join(iso2.root, "fail-init-events.jsonl");
  const failinitRun = runCodebuddy({
    bin: args.bin,
    args: [
      "mcp",
      "add-json",
      "-s",
      "user",
      FAILINIT_SERVER_NAME,
      JSON.stringify({
        type: "stdio",
        command: process.execPath,
        args: [writeShim(iso2.root, "fail-init-shim.mjs", RECORDING_SHIM)],
        env: { CODEBUDDY_PROBE_MARKER: failinitMarker, CODEBUDDY_PROBE_MODE: "fail-init" }
      })
    ],
    cwd: iso2.workspace,
    iso: iso2,
    timeoutMs: args.timeoutSec * 1e3,
    log: invocations2
  });
  const armsListRun = runCodebuddy({ bin: args.bin, args: ["mcp", "list"], cwd: iso2.nestedCwd, iso: iso2, timeoutMs: args.timeoutSec * 1e3, log: invocations2 });
  const armsReading = parseMcpList(armsListRun.stdout, armsListRun.stderr);
  report.listRuns.push(listRunReading("nested-cwd-negative-arms", iso2.nestedCwd, armsListRun, armsReading));
  const nospawnReading = readingFor(armsReading, NOSPAWN_SERVER_NAME);
  const failinitReading = readingFor(armsReading, FAILINIT_SERVER_NAME);
  const failinitEvents = readJsonl(failinitMarker);
  const failinitRequests = failinitEvents.events.filter((e) => e.ev === "request").map((r) => String(r.method ?? ""));
  report.arms.spawnFailure = nospawnReading.status === "failed-to-connect" ? {
    state: "passed",
    detail: "a server whose command does not exist is reported \u2717 Failed to connect, distinct from the healthy \u2713",
    failureDetected: true,
    diagnosticNamed: false,
    evidence: { addExit: nospawnRun.status, listLine: nospawnReading.rawLine }
  } : nospawnReading.status === "connected" ? {
    state: "failed",
    detail: "a server whose command does not exist was reported HEALTHY \u2014 the failure cell is not distinguishable",
    failureDetected: false,
    diagnosticNamed: false,
    evidence: { addExit: nospawnRun.status, listLine: nospawnReading.rawLine }
  } : {
    state: "not-evaluated",
    detail: `the spawn-failure server was not exercised (add exit=${nospawnRun.status}, list status=${nospawnReading.status ?? "not listed"})`,
    failureDetected: null,
    diagnosticNamed: null,
    evidence: { addExit: nospawnRun.status, listRaw: truncate(armsListRun.stdout, 300) }
  };
  report.arms.initializeFailure = failinitReading.status === "failed-to-connect" ? {
    state: "passed",
    detail: `a server that refuses initialize is reported \u2717 Failed to connect; its own log records it received [${failinitRequests.join(", ") || "no requests"}]`,
    failureDetected: true,
    diagnosticNamed: false,
    evidence: { addExit: failinitRun.status, listLine: failinitReading.rawLine, fixtureMethods: failinitRequests }
  } : failinitReading.status === "connected" ? {
    state: "failed",
    detail: "a server that refuses initialize was reported HEALTHY \u2014 the initialize cell is not distinguishable",
    failureDetected: false,
    diagnosticNamed: false,
    evidence: { addExit: failinitRun.status, listLine: failinitReading.rawLine, fixtureMethods: failinitRequests }
  } : {
    state: "not-evaluated",
    detail: `the initialize-failure server was not exercised (add exit=${failinitRun.status}, list status=${failinitReading.status ?? "not listed"})`,
    failureDetected: null,
    diagnosticNamed: null,
    evidence: { addExit: failinitRun.status, listRaw: truncate(armsListRun.stdout, 300) }
  };
  const badPath = isolatedServersAfterAdd.userScope.path;
  const goodConfig = fs4.existsSync(badPath) ? fs4.readFileSync(badPath, "utf8") : null;
  let badArm;
  if (goodConfig === null) {
    badArm = { state: "not-evaluated", detail: "no isolated user-scope config existed to corrupt", failureDetected: null, diagnosticNamed: null };
  } else {
    fs4.writeFileSync(badPath, '{ "mcpServers": { "phase0-shim": { this is not JSON\n');
    const corruptRun = runCodebuddy({ bin: args.bin, args: ["mcp", "list"], cwd: iso2.nestedCwd, iso: iso2, timeoutMs: args.timeoutSec * 1e3, log: invocations2 });
    const corruptReading = parseMcpList(corruptRun.stdout, corruptRun.stderr);
    report.listRuns.push(listRunReading("nested-cwd-corrupt-config", iso2.nestedCwd, corruptRun, corruptReading));
    const shimStillListed = corruptReading.entries.some((e) => e.name === SHIM_SERVER_NAME);
    const diagnosticNamed = /invalid|corrupt|cannot|could not|unable to|parse|JSON/i.test(`${corruptRun.stdout}${corruptRun.stderr}`);
    fs4.writeFileSync(badPath, goodConfig);
    const restoredRun = runCodebuddy({ bin: args.bin, args: ["mcp", "list"], cwd: iso2.nestedCwd, iso: iso2, timeoutMs: args.timeoutSec * 1e3, log: invocations2 });
    const restoredReading = parseMcpList(restoredRun.stdout, restoredRun.stderr);
    report.listRuns.push(listRunReading("nested-cwd-restored-config", iso2.nestedCwd, restoredRun, restoredReading));
    const restoredStatus = readingFor(restoredReading, SHIM_SERVER_NAME).status;
    badArm = shimStillListed ? {
      state: "failed",
      detail: "a corrupted config still listed the configured server \u2014 the corruption was reported as healthy",
      failureDetected: false,
      diagnosticNamed,
      evidence: { listRaw: truncate(corruptRun.stdout, 300), exit: corruptRun.status }
    } : {
      state: "passed",
      detail: `a corrupted config yields ${corruptReading.noneConfigured ? '"No MCP servers configured"' : "no connected entry"} (exit ${corruptRun.status}) \u2014 distinct from the healthy arm` + (diagnosticNamed ? "" : ", but the corruption itself is NOT named (the CLI silently treats an unreadable config as empty)"),
      failureDetected: true,
      diagnosticNamed,
      evidence: {
        corruptListRaw: truncate(corruptRun.stdout, 300),
        corruptExit: corruptRun.status,
        restoredStatus,
        recoveryObserved: restoredStatus === "connected"
      }
    };
    if (restoredStatus !== "connected") {
      observations.push("the bad-config arm restored the original file but the client did not report \u2713 Connected again \u2014 the corruption reading may be confounded, re-run before trusting it");
    }
  }
  report.arms.badConfig = badArm;
  const after = fingerprintPaths(realConfigPaths);
  report.isolationProof = {
    configPaths: realConfigPaths,
    before,
    after,
    differences: diffFingerprints(before, after),
    realHomeDirActivity: {
      before: before[realConfigDir] ?? null,
      after: after[realConfigDir] ?? null,
      note: "recorded, not gated: a concurrent CodeBuddy session may touch runtime state under the real config dir; the GATED claim is the four config files above"
    }
  };
  const diffs = report.isolationProof.differences;
  report.checks.userConfigUntouched = diffs.length === 0 ? {
    state: "passed",
    detail: `${realConfigPaths.length} real config paths are byte-identical before/after (sha256 + size + mtime), while every CLI spawn ran with HOME=${iso2.homeDir} and CODEBUDDY_CONFIG_DIR=${iso2.configDir}`,
    evidence: { paths: realConfigPaths, before, after: { identical: true }, realHome }
  } : {
    state: "failed",
    detail: `the real config changed during the run: ${diffs.join("; ")}`,
    evidence: { differences: diffs, before, after }
  };
  finalise(report, args, before, realHome, realConfigPaths);
  return report;
}
function finalise(report, args, before, realHome, realConfigPaths) {
  const invocations2 = report.invocations;
  const modelCapable = invocations2.filter((r) => r.modelCapable);
  const allRedirected = invocations2.length > 0 && invocations2.every(
    (r) => r.homeDir !== null && r.configDir !== null && r.blockedModelBaseUrl === BLOCKED_MODEL_BASE_URL && r.homeDir !== realHome
  );
  report.modelServiceProof = {
    invocationCount: invocations2.length,
    modelCapableInvocations: modelCapable.length,
    blockedBaseUrl: BLOCKED_MODEL_BASE_URL,
    allInvocationsRedirected: allRedirected,
    rule: "every spawned CLI ran with HOME + CODEBUDDY_CONFIG_DIR redirected to the isolated root and CODEBUDDY_BASE_URL pointed at a discard port; an argv that could start an agent session is counted as modelCapable"
  };
  report.checks.noModelCalls = invocations2.length === 0 ? { state: "not-evaluated", detail: "no CLI invocation was made, so nothing about model calls can be measured", evidence: { realHome, realConfigPaths } } : modelCapable.length === 0 && allRedirected ? {
    state: "passed",
    detail: `${invocations2.length} CLI invocations, 0 model-capable argv, every one redirected (HOME/CODEBUDDY_CONFIG_DIR) and pointed at a discard model endpoint`,
    evidence: { argvSample: invocations2.map((r) => r.argv.join(" ")), before: Object.keys(before) }
  } : {
    state: "failed",
    detail: `${modelCapable.length} model-capable invocation(s) and/or an invocation ran without the isolated env (allRedirected=${allRedirected})`,
    evidence: { modelCapable: modelCapable.map((r) => ({ argv: r.argv, cwd: r.cwd })) }
  };
  const required = [
    report.checks.cli,
    report.checks.configScope,
    report.checks.healthCheck,
    report.checks.userConfigUntouched,
    report.checks.noModelCalls
  ];
  const armStates = Object.values(report.arms).map((a) => a.state);
  report.verdict = verdictFrom([...required.map((c) => c.state), ...armStates]);
  report.measured = invocations2.length > 0 && required.every((c) => c.state !== "not-evaluated") && armStates.every((s) => s !== "not-evaluated");
  for (const c of required) {
    if (c.state === "not-evaluated") report.notEvaluatedReasons.push(`${c.detail}`);
  }
  for (const [name, arm] of Object.entries(report.arms)) {
    if (arm.state === "not-evaluated") report.notEvaluatedReasons.push(`${name}: ${arm.detail}`);
  }
  if (report.verdict === "not-evaluated" && report.notEvaluatedReasons.length === 0) {
    report.notEvaluatedReasons.push("one or more checks could not be evaluated");
  }
  void args;
}
function printHuman(r) {
  const out = (s) => process.stdout.write(`${s}
`);
  out(`=== ${PROBE} (codebuddy ${r.codebuddy.version ?? "not found"}) ===`);
  out(`client:    ${r.codebuddy.bin}${r.codebuddy.found ? "" : " (NOT usable)"}`);
  out(`current user config: ${r.currentUserConfig.configDir} (${r.currentUserConfig.state}, servers: ${r.currentUserConfig.servers.join(", ") || "none"})`);
  out(`isolated:  HOME=${r.isolated.homeDir || "?"} CONFIG=${r.isolated.configDir || "?"}`);
  out(`           workspace=${r.isolated.workspace || "?"} nested=${r.isolated.nestedCwd || "?"}`);
  for (const [name, c] of Object.entries(r.checks)) out(`${c.state === "passed" ? "PASS" : c.state === "failed" ? "FAIL" : "SKIP"} ${name}: ${c.detail}`);
  for (const [name, a] of Object.entries(r.arms)) out(`${a.state === "passed" ? "ARM-PASS" : a.state === "failed" ? "ARM-FAIL" : "ARM-SKIP"} ${name}: ${a.detail}`);
  for (const s of Object.values(r.configurationScopes)) {
    out(`scope ${s.scope}: ${s.configPath} written=${s.written} status@project=${s.observedStatus ?? "not listed"} nested-visible=${s.visibleFromNested}`);
  }
  out(`invocations: ${r.modelServiceProof.invocationCount} (model-capable: ${r.modelServiceProof.modelCapableInvocations})`);
  for (const o of r.observations) out(`note: ${o}`);
  for (const n of r.notEvaluatedReasons) out(`not-evaluated: ${n}`);
  out(`=== VERDICT: ${r.verdict.toUpperCase()} (measured=${r.measured}) ===`);
}
function main() {
  const argv = process.argv.slice(2);
  const args = parseArgs2(argv);
  const script = path4.relative(process.cwd(), process.argv[1] ?? "codebuddy-compat-probe.ts");
  const command = {
    node: process.argv[0],
    script,
    args: argv,
    line: `${process.execPath} --experimental-strip-types ${script} ${argv.join(" ")}`.trim()
  };
  const report = probe({ bin: args.bin, timeoutSec: args.timeoutSec, live: args.live, keepIsolated: args.keepIsolated, command });
  if (args.json) process.stdout.write(`${JSON.stringify(report, null, 2)}
`);
  else printHuman(report);
  const defaultExit = report.verdict === "passed" ? 0 : report.verdict === "failed" ? 1 : 3;
  if (args.assertMeasured && !(report.measured && report.verdict === "passed")) return 1;
  return defaultExit;
}
if (isDirectEntrySafe(PROBE)) process.exit(main());

// .tmp-dist-publish-worktrees/publish-5xBrmt/scripts/codebuddy-mcp-path-probe.ts
var PROBE2 = "codebuddy-mcp-path-probe";
var SERVER_NAME = "quay";
var PROXIED_SERVER_NAME = "quay-proxied";
var FAIL_INIT_SERVER_NAME = "quay-fail-init";
var TOOLS_ERROR_SERVER_NAME = "quay-tools-error";
var TASK_MANAGEMENT_TOOLS = ["task_list", "task_get", "task_write", "task_check", "task_delete", "gate_run", "goal_list"];
function parseArgs3(argv) {
  const repoRoot = path5.resolve(path5.dirname(fileURLToPath(import.meta.url)), "..", "..");
  const parsed2 = parseArgs(["node", PROBE2, ...argv], {
    minArgs: 0,
    usage: "[--json] [--workspace <dir>] [--provider <id>] [--codebuddy <path>] [--timeout <seconds>] [--no-live] [--assert-measured] [--keep-isolated] [--evidence <path>]",
    help: "return",
    errors: "return",
    unknown: "reject",
    flags: {
      json: { type: "boolean" },
      workspace: { type: "string" },
      provider: { type: "string" },
      codebuddy: { type: "string" },
      timeout: { type: "string" },
      "no-live": { type: "boolean" },
      "assert-measured": { type: "boolean" },
      "keep-isolated": { type: "boolean" },
      evidence: { type: "string" }
    }
  });
  if (parsed2.help) {
    process.stdout.write(usageText2());
    process.exit(0);
  }
  const usageError = parsed2.error?.replace(/^unknown argument: /, "unknown argument ") ?? (parsed2.args.length > 0 ? `unknown argument ${parsed2.args[0]}` : void 0);
  if (usageError) {
    process.stderr.write(`${PROBE2}: ${usageError}
`);
    process.stdout.write(usageText2());
    process.exit(2);
  }
  const timeout = stringFlag(parsed2.flags, "timeout");
  const timeoutSec = timeout === void 0 ? 120 : Number(timeout);
  if (!Number.isFinite(timeoutSec) || timeoutSec <= 0) {
    process.stderr.write(`${PROBE2}: --timeout must be a positive number of seconds
`);
    process.exit(2);
  }
  const workspace = stringFlag(parsed2.flags, "workspace");
  const provider = stringFlag(parsed2.flags, "provider");
  const bin = stringFlag(parsed2.flags, "codebuddy");
  const evidence = stringFlag(parsed2.flags, "evidence");
  return {
    json: parsed2.flags.json === true,
    workspace: workspace === void 0 ? repoRoot : path5.resolve(workspace),
    provider: provider ? provider : null,
    bin: bin ? bin : "codebuddy",
    timeoutSec,
    live: parsed2.flags["no-live"] !== true,
    assertMeasured: parsed2.flags["assert-measured"] === true,
    keepIsolated: parsed2.flags["keep-isolated"] === true,
    evidence: evidence ? path5.resolve(evidence) : null
  };
}
function usageText2() {
  return `Usage: node --experimental-strip-types plugin/scripts/codebuddy-mcp-path-probe.ts [--json] [--workspace <dir>] [--provider <id>] [--codebuddy <path>] [--timeout <seconds>] [--no-live] [--assert-measured] [--keep-isolated] [--evidence <path>]
  Exit: 0 passed \xB7 1 failed \xB7 3 not-evaluated (nothing to handshake / no reading obtained)
`;
}
function resolveProviderDeclaration(workspace, providerId) {
  const reasons = [];
  const configPath = path5.join(workspace, ".quay", "config.yml");
  const coreSemantics = "Core connectResolvedProvider: provider.dir = path.resolve(workspaceRoot, provider.path); argv = mcp_entry as written, launched with cwd = provider.dir; env = provider.env with ./ ../ values resolved from workspaceRoot. A CodeBuddy spawn runs from the SESSION dir, so relative argv entries are absolutized here and `node` becomes the running interpreter.";
  let doc = null;
  if (fs5.existsSync(configPath)) {
    try {
      doc = (0, import_yaml.parse)(fs5.readFileSync(configPath, "utf8"));
    } catch (err) {
      reasons.push(`${configPath} is unparsable: ${err.message}`);
      doc = null;
    }
  } else {
    reasons.push(`${configPath} does not exist`);
  }
  const candidates = [];
  if (doc && doc.providers && typeof doc.providers === "object") {
    for (const [id, entry] of Object.entries(doc.providers)) {
      if (!entry || typeof entry !== "object") continue;
      if (entry.enabled === false) continue;
      candidates.push({ id, entry });
    }
  }
  const chosen = providerId ? candidates.find((c) => c.id === providerId) ?? null : candidates.find((c) => c.id === "native") ?? candidates[0] ?? null;
  if (chosen) {
    const rawEntry = Array.isArray(chosen.entry.mcp_entry) ? chosen.entry.mcp_entry.map(String) : null;
    const rawEnv = chosen.entry.env && typeof chosen.entry.env === "object" ? Object.fromEntries(Object.entries(chosen.entry.env).map(([k, v]) => [k, String(v)])) : null;
    const providerPathRaw = typeof chosen.entry.path === "string" && chosen.entry.path !== "" ? chosen.entry.path : ".";
    const providerDir = path5.resolve(workspace, providerPathRaw);
    if (!rawEntry || rawEntry.length === 0) {
      reasons.push(`${configPath}: providers.${chosen.id} declares no mcp_entry`);
      return { source: configPath, provider: chosen.id, rawMcpEntry: rawEntry, rawEnv, providerPath: providerDir, argv: null, env: null, targetExists: false, coreSemantics, reasons };
    }
    const argv = rawEntry.map((token, idx) => {
      if (idx === 0) return token === "node" ? process.execPath : token;
      return token.startsWith("./") || token.startsWith("../") ? path5.resolve(providerDir, token) : token;
    });
    const env = {};
    for (const [key, value] of Object.entries(rawEnv ?? {})) {
      env[key] = value.startsWith("./") || value.startsWith("../") ? path5.resolve(workspace, value) : value;
    }
    const scriptToken = argv.find((t, i) => i > 0 && !t.startsWith("-"));
    const targetExists = scriptToken === void 0 ? true : fs5.existsSync(scriptToken);
    if (!targetExists) reasons.push(`the resolved launch target does not exist: ${scriptToken}`);
    return { source: configPath, provider: chosen.id, rawMcpEntry: rawEntry, rawEnv, providerPath: providerDir, argv, env, targetExists, coreSemantics, reasons };
  }
  reasons.push(`${configPath}: no enabled provider declares mcp_entry`);
  const pluginMcp = path5.join(workspace, "plugin", ".mcp.json");
  if (fs5.existsSync(pluginMcp)) {
    try {
      const parsed2 = JSON.parse(fs5.readFileSync(pluginMcp, "utf8"));
      const entry = parsed2.mcpServers?.quay ?? parsed2.quay;
      if (entry && typeof entry.command === "string" && Array.isArray(entry.args)) {
        const pluginRoot = path5.join(workspace, "plugin");
        const expand = (s) => s.replace(/\$\{(?:CLAUDE_)?PLUGIN_ROOT\}/g, pluginRoot);
        const rawEntry = [entry.command, ...entry.args.map(String)];
        const argv = rawEntry.map((token, idx) => idx === 0 ? token === "node" ? process.execPath : token : expand(token));
        const env = Object.fromEntries(Object.entries(entry.env ?? {}).map(([k, v]) => [k, expand(String(v))]));
        const scriptToken = argv.find((t, i) => i > 0 && !t.startsWith("-"));
        const targetExists = scriptToken === void 0 ? true : fs5.existsSync(scriptToken);
        if (!targetExists) reasons.push(`the plugin/.mcp.json launch target does not exist: ${scriptToken}`);
        return {
          source: pluginMcp,
          provider: "native",
          rawMcpEntry: rawEntry,
          rawEnv: entry.env ?? null,
          providerPath: pluginRoot,
          argv,
          env,
          targetExists,
          coreSemantics,
          reasons: [...reasons, "fell back to plugin/.mcp.json because .quay/config.yml declared no launchable provider"]
        };
      }
      reasons.push(`${pluginMcp}: no usable quay entry`);
    } catch (err) {
      reasons.push(`${pluginMcp} is unparsable: ${err.message}`);
    }
  } else {
    reasons.push(`${pluginMcp} does not exist`);
  }
  return { source: null, provider: null, rawMcpEntry: null, rawEnv: null, providerPath: null, argv: null, env: null, targetExists: false, coreSemantics, reasons };
}
function parseLine(line) {
  if (typeof line !== "string") return null;
  try {
    return JSON.parse(line);
  } catch {
    return null;
  }
}
function judgeProxyLog(events) {
  const clientLines = events.filter((e) => e.ev === "client->server").map((e) => parseLine(e.line)).filter((m) => m !== null);
  const serverLines = events.filter((e) => e.ev === "server->client").map((e) => parseLine(e.line)).filter((m) => m !== null);
  const spawn2 = events.find((e) => e.ev === "proxy-spawn") ?? null;
  const initReq = clientLines.find((m) => m.method === "initialize") ?? null;
  const initId = initReq ? initReq.id : void 0;
  const initRes = initId === void 0 ? null : serverLines.find((m) => m.id === initId) ?? null;
  const initParams = initReq ? initReq.params : void 0;
  const initResult = initRes ? initRes.result : void 0;
  const toolsReq = clientLines.find((m) => m.method === "tools/list") ?? null;
  const toolsId = toolsReq ? toolsReq.id : void 0;
  const toolsRes = toolsId === void 0 ? null : serverLines.find((m) => m.id === toolsId) ?? null;
  const toolsResult = toolsRes ? toolsRes.result : void 0;
  const toolNames = Array.isArray(toolsResult?.tools) ? toolsResult.tools.map((t) => String(t?.name ?? "")).filter(Boolean) : [];
  return {
    eventsSeen: events.length,
    initializeRequest: {
      seen: initReq !== null,
      method: initReq ? String(initReq.method) : null,
      clientInfo: initParams ? initParams.clientInfo : null,
      protocolVersion: initParams ? initParams.protocolVersion ?? null : null
    },
    initializeResponse: {
      seen: initRes !== null,
      ok: Boolean(initRes && !initRes.error && initResult?.serverInfo),
      protocolVersion: initResult ? initResult.protocolVersion ?? null : null,
      serverInfo: initResult ? initResult.serverInfo ?? null : null,
      error: initRes ? initRes.error ?? null : null
    },
    toolsRequest: { seen: toolsReq !== null },
    toolsResponse: {
      seen: toolsRes !== null,
      ok: Boolean(toolsRes && !toolsRes.error && toolNames.length > 0),
      count: toolNames.length,
      names: toolNames,
      error: toolsRes ? toolsRes.error ?? null : null
    },
    proxySpawn: {
      cwd: spawn2 && typeof spawn2.cwd === "string" ? spawn2.cwd : null,
      target: spawn2 ? spawn2.target ?? null : null
    }
  };
}
function probe2(args) {
  const realHome = os3.homedir();
  const { configDir: realConfigDir, paths: realConfigPaths } = userConfigPaths(realHome);
  const invocations2 = [];
  const observations = [];
  const notEvaluatedReasons = [];
  const before = fingerprintPaths(realConfigPaths);
  const declaration = resolveProviderDeclaration(args.workspace, args.provider);
  const report = {
    probe: "codebuddy-mcp-path-probe",
    generatedAt: (/* @__PURE__ */ new Date()).toISOString(),
    command: args.command,
    codebuddy: { found: false, path: null, version: null, bin: args.bin },
    workspace: args.workspace,
    nestedCwd: "",
    declaration,
    currentUserConfig: readCurrentUserConfig(realHome),
    isolated: {
      root: "",
      homeDir: "",
      configDir: "",
      workspace: "",
      nestedCwd: "",
      envOverrides: {},
      workspaceConfigCopied: false,
      workspaceConfigFoundFromNestedCwd: false,
      keptAfterRun: args.keepIsolated
    },
    checks: {
      declaration: { state: "not-evaluated", detail: "not run" },
      configScope: { state: "not-evaluated", detail: "not run" },
      codebuddyClient: { state: "not-evaluated", detail: "not run" },
      spawnCwd: { state: "not-evaluated", detail: "not run" },
      initialize: { state: "not-evaluated", detail: "not run" },
      tools: { state: "not-evaluated", detail: "not run" },
      negativeControls: { state: "not-evaluated", detail: "not run" },
      userConfigUntouched: { state: "not-evaluated", detail: "not run" },
      noModelCalls: { state: "not-evaluated", detail: "not run" }
    },
    quayPositiveControl: judgeProxyLog([]),
    arms: {
      failInit: { state: "not-evaluated", detail: "not run", failureDetected: null, diagnosticNamed: null },
      toolsError: { state: "not-evaluated", detail: "not run", failureDetected: null, diagnosticNamed: null }
    },
    dimensions: {
      projectScopeInSession: {
        state: "not-evaluated",
        reason: "a project-scoped `.mcp.json` server is reported `Needs approval` by `mcp list`; whether an APPROVED SESSION reads it requires a model round-trip, which Phase 0 does not perform"
      },
      modelRoundTripToolDiscovery: {
        state: "not-evaluated",
        reason: "the tool count here is the CLI own MCP client recording (`mcp list` health check); tool discovery INSIDE a model session is a different path and was not exercised"
      }
    },
    listRuns: [],
    isolationProof: { configPaths: realConfigPaths, before, after: {}, differences: [] },
    modelServiceProof: {
      invocationCount: 0,
      modelCapableInvocations: 0,
      blockedBaseUrl: BLOCKED_MODEL_BASE_URL,
      allInvocationsRedirected: false,
      rule: "every spawned CLI ran with HOME + CODEBUDDY_CONFIG_DIR redirected to the isolated root and CODEBUDDY_BASE_URL pointed at a discard port; an argv that could start an agent session is counted as modelCapable"
    },
    invocations: invocations2,
    observations,
    verdict: "not-evaluated",
    notEvaluatedReasons,
    measured: false
  };
  report.checks.declaration = declaration.argv && declaration.targetExists ? {
    state: "passed",
    detail: `declaration read from ${declaration.source} (provider ${declaration.provider}); argv: ${declaration.argv.join(" ")}`,
    evidence: {
      source: declaration.source,
      provider: declaration.provider,
      rawMcpEntry: declaration.rawMcpEntry,
      rawEnv: declaration.rawEnv,
      providerPath: declaration.providerPath,
      argv: declaration.argv,
      env: declaration.env,
      coreSemantics: declaration.coreSemantics
    }
  } : {
    state: "not-evaluated",
    detail: `no launchable Quay MCP declaration: ${declaration.reasons.join("; ") || "unknown reason"}`,
    evidence: { source: declaration.source, provider: declaration.provider, reasons: declaration.reasons }
  };
  if (!args.live) {
    notEvaluatedReasons.push("--no-live: no CLI reading was taken, so the MCP path was not measured");
    finalise2(report, realHome, realConfigPaths, before);
    return report;
  }
  const iso2 = makeIsolation("codebuddy-path-");
  try {
    return measureInIsolation2(report, args, iso2, before, realHome, realConfigDir, realConfigPaths);
  } finally {
    if (!args.keepIsolated) removeIsolation(iso2);
  }
}
function listRunReading2(label, run, reading, cwd) {
  void reading;
  return { label, cwd, exit: run.status, stdout: truncate(run.stdout, 4e3), stderr: truncate(run.stderr, 1e3) };
}
function measureInIsolation2(report, args, iso2, before, realHome, realConfigDir, realConfigPaths) {
  const invocations2 = report.invocations;
  const observations = report.observations;
  const notEvaluatedReasons = report.notEvaluatedReasons;
  const declaration = report.declaration;
  const realConfigYml = path5.join(args.workspace, ".quay", "config.yml");
  const workspaceConfigCopied = fs5.existsSync(realConfigYml);
  if (workspaceConfigCopied) {
    fs5.mkdirSync(path5.join(iso2.workspace, ".quay"), { recursive: true });
    fs5.copyFileSync(realConfigYml, path5.join(iso2.workspace, ".quay", "config.yml"));
  }
  report.isolated = {
    root: iso2.root,
    homeDir: iso2.homeDir,
    configDir: iso2.configDir,
    workspace: iso2.workspace,
    nestedCwd: iso2.nestedCwd,
    envOverrides: { HOME: iso2.homeDir, CODEBUDDY_CONFIG_DIR: iso2.configDir, CODEBUDDY_BASE_URL: BLOCKED_MODEL_BASE_URL },
    workspaceConfigCopied,
    workspaceConfigFoundFromNestedCwd: workspaceConfigFound(iso2.nestedCwd),
    keptAfterRun: args.keepIsolated
  };
  report.nestedCwd = iso2.nestedCwd;
  const versionRun = runCodebuddy({ bin: args.bin, args: ["--version"], cwd: iso2.workspace, iso: iso2, timeoutMs: args.timeoutSec * 1e3, log: invocations2 });
  const version2 = versionRun.stdout ? parseVersion(versionRun.stdout) : null;
  report.codebuddy = {
    found: versionRun.error === null && versionRun.status === 0 && version2 !== null,
    path: versionRun.error === null && versionRun.status === 0 && version2 !== null ? args.bin : null,
    version: version2,
    bin: args.bin
  };
  if (!report.codebuddy.found) {
    notEvaluatedReasons.push(
      versionRun.error !== null ? `no client at "${args.bin}": ${versionRun.error} \u2014 nothing about the MCP path can be measured` : `"${args.bin} --version" produced no parseable version (exit ${versionRun.status})`
    );
    report.arms.failInit = { state: "not-evaluated", detail: "the client is missing \u2014 this control was not exercised", failureDetected: null, diagnosticNamed: null };
    report.arms.toolsError = { state: "not-evaluated", detail: "the client is missing \u2014 this control was not exercised", failureDetected: null, diagnosticNamed: null };
    finalise2(report, realHome, realConfigPaths, before);
    return report;
  }
  if (!declaration.argv) {
    notEvaluatedReasons.push(report.checks.declaration.detail);
    finalise2(report, realHome, realConfigPaths, before);
    return report;
  }
  const addRun = runCodebuddy({
    bin: args.bin,
    args: ["mcp", "add-json", "-s", "user", SERVER_NAME, JSON.stringify({ type: "stdio", command: declaration.argv[0], args: declaration.argv.slice(1), env: declaration.env ?? {} })],
    cwd: iso2.workspace,
    iso: iso2,
    timeoutMs: args.timeoutSec * 1e3,
    log: invocations2
  });
  const userScopeFile = path5.join(iso2.configDir, ".mcp.json");
  const userScopeReading = readMcpConfigFile(userScopeFile);
  const configWritten = addRun.status === 0 && (userScopeReading.servers ?? []).includes(SERVER_NAME);
  const directListRun = runCodebuddy({ bin: args.bin, args: ["mcp", "list"], cwd: iso2.nestedCwd, iso: iso2, timeoutMs: args.timeoutSec * 1e3, log: invocations2 });
  const directReading = parseMcpList(directListRun.stdout, directListRun.stderr);
  report.listRuns.push(listRunReading2("nested-cwd-direct-quay", directListRun, directReading, iso2.nestedCwd));
  const directEntry = findEntry(directReading, SERVER_NAME);
  report.checks.configScope = configWritten ? {
    state: "passed",
    detail: `the CLI own writer put "${SERVER_NAME}" into ${userScopeFile} under CODEBUDDY_CONFIG_DIR=${iso2.configDir} (not the user's ${realConfigDir})`,
    evidence: { exit: addRun.status, configPath: userScopeFile, servers: userScopeReading.servers, configSha256: fingerprintPaths([userScopeFile])[userScopeFile]?.sha256 ?? null }
  } : {
    state: "failed",
    detail: `"mcp add-json -s user" exited ${addRun.status} and ${userScopeFile} carries ${userScopeReading.servers ? `${userScopeReading.servers.length} server(s)` : "no readable server map"}`,
    evidence: { exit: addRun.status, stdout: truncate(addRun.stdout, 400), stderr: truncate(addRun.stderr, 400), path: userScopeFile }
  };
  report.checks.codebuddyClient = directEntry ? directEntry.status === "connected" ? {
    state: "passed",
    detail: "the CLI own MCP client reported \u2713 Connected for the declared Quay server, from a nested temp-workspace cwd",
    evidence: { listLine: directEntry.raw, cwd: iso2.nestedCwd, exit: directListRun.status }
  } : {
    state: "failed",
    detail: `the declared Quay server was listed but the client reported ${directEntry.status}`,
    evidence: { listLine: directEntry.raw, exit: directListRun.status }
  } : {
    state: "failed",
    detail: `the declared Quay server was not listed at all (${directReading.noneConfigured ? "the client reported no configured servers" : "no line for it"})`,
    evidence: { listRaw: truncate(directReading.raw, 400) }
  };
  const proxyLog = path5.join(iso2.root, "proxy-quay.jsonl");
  const proxyPath = writeShim(iso2.root, "mcp-proxy.mjs", PROXY_SHIM);
  const proxiedEntry = {
    type: "stdio",
    command: process.execPath,
    args: [proxyPath],
    env: {
      CODEBUDDY_PROXY_LOG: proxyLog,
      CODEBUDDY_PROXY_TARGET: JSON.stringify({ command: declaration.argv[0], args: declaration.argv.slice(1), env: declaration.env ?? {} })
    }
  };
  const addProxied = runCodebuddy({
    bin: args.bin,
    args: ["mcp", "add-json", "-s", "user", PROXIED_SERVER_NAME, JSON.stringify(proxiedEntry)],
    cwd: iso2.workspace,
    iso: iso2,
    timeoutMs: args.timeoutSec * 1e3,
    log: invocations2
  });
  const proxiedListRun = runCodebuddy({ bin: args.bin, args: ["mcp", "list"], cwd: iso2.nestedCwd, iso: iso2, timeoutMs: args.timeoutSec * 1e3, log: invocations2 });
  const proxiedReading = parseMcpList(proxiedListRun.stdout, proxiedListRun.stderr);
  report.listRuns.push(listRunReading2("nested-cwd-proxied-quay", proxiedListRun, proxiedReading, iso2.nestedCwd));
  const proxiedEntryLine = findEntry(proxiedReading, PROXIED_SERVER_NAME);
  const proxyEvents = readJsonl(proxyLog);
  const judgment = judgeProxyLog(proxyEvents.events);
  report.quayPositiveControl = judgment;
  const spawnCwdMeasured = judgment.proxySpawn.cwd;
  report.checks.spawnCwd = spawnCwdMeasured ? spawnCwdMeasured === iso2.nestedCwd ? {
    state: "passed",
    detail: `the server process was spawned with cwd=${spawnCwdMeasured} (the nested cwd the CLI was launched from)`,
    evidence: { measuredSpawnCwd: spawnCwdMeasured, expectedCwd: iso2.nestedCwd, proxyTarget: judgment.proxySpawn.target }
  } : {
    state: "failed",
    detail: `the server process was spawned with cwd=${spawnCwdMeasured}, not the session cwd ${iso2.nestedCwd} \u2014 argv absolutization assumptions may not hold`,
    evidence: { measuredSpawnCwd: spawnCwdMeasured, expectedCwd: iso2.nestedCwd }
  } : {
    state: "not-evaluated",
    detail: `the proxy recorded no spawn event (log missing=${proxyEvents.missing}, events=${judgment.eventsSeen}) \u2014 the spawn cwd was not measured`,
    evidence: { proxyLog, addExit: addProxied.status, listExit: proxiedListRun.status, listLine: proxiedEntryLine?.raw ?? null }
  };
  report.checks.initialize = judgment.initializeRequest.seen && judgment.initializeResponse.ok ? {
    state: "passed",
    detail: `the client completed initialize with the Quay MCP server; the server answered protocolVersion ${judgment.initializeResponse.protocolVersion ?? "?"}`,
    evidence: {
      clientRequest: judgment.initializeRequest,
      serverResponse: judgment.initializeResponse,
      note: "both lines were read out of the transparent proxy log \u2014 the request is the CLIENT own, the result is the SERVER own"
    }
  } : {
    state: "failed",
    detail: judgment.initializeRequest.seen ? `the client sent initialize but the server response was not a success (${JSON.stringify(judgment.initializeResponse.error)})` : "the client never sent initialize through the proxy",
    evidence: { judgment, proxyLogMissing: proxyEvents.missing }
  };
  const taskTools = judgment.toolsResponse.names.filter((n) => TASK_MANAGEMENT_TOOLS.includes(n));
  report.checks.tools = judgment.toolsRequest.seen && judgment.toolsResponse.ok ? {
    state: "passed",
    detail: `the client discovered ${judgment.toolsResponse.count} tool(s), including ${taskTools.length} of the ${TASK_MANAGEMENT_TOOLS.length} task-management tools checked`,
    evidence: {
      count: judgment.toolsResponse.count,
      names: judgment.toolsResponse.names,
      taskManagementToolsPresent: taskTools,
      taskManagementToolsMissing: TASK_MANAGEMENT_TOOLS.filter((t) => !judgment.toolsResponse.names.includes(t)),
      source: "the client own tools/list response, relayed by the proxy"
    }
  } : {
    state: "failed",
    detail: judgment.toolsRequest.seen ? `the client requested tools/list but no usable tool list came back (${JSON.stringify(judgment.toolsResponse.error)})` : "the client never requested tools/list through the proxy",
    evidence: { judgment }
  };
  const failInitShim = writeShim(iso2.root, "fail-init-shim.mjs", RECORDING_SHIM);
  const failInitTarget = { command: process.execPath, args: [failInitShim], env: { CODEBUDDY_PROBE_MODE: "fail-init", CODEBUDDY_PROBE_MARKER: path5.join(iso2.root, "fail-init-events.jsonl") } };
  const failInitLog = path5.join(iso2.root, "proxy-fail-init.jsonl");
  runCodebuddy({
    bin: args.bin,
    args: [
      "mcp",
      "add-json",
      "-s",
      "user",
      FAIL_INIT_SERVER_NAME,
      JSON.stringify({ type: "stdio", command: process.execPath, args: [proxyPath], env: { CODEBUDDY_PROXY_LOG: failInitLog, CODEBUDDY_PROXY_TARGET: JSON.stringify(failInitTarget) } })
    ],
    cwd: iso2.workspace,
    iso: iso2,
    timeoutMs: args.timeoutSec * 1e3,
    log: invocations2
  });
  const toolsErrorShim = writeShim(iso2.root, "tools-error-shim.mjs", RECORDING_SHIM);
  const toolsErrorTarget = { command: process.execPath, args: [toolsErrorShim], env: { CODEBUDDY_PROBE_MODE: "tools-error", CODEBUDDY_PROBE_MARKER: path5.join(iso2.root, "tools-error-events.jsonl") } };
  const toolsErrorLog = path5.join(iso2.root, "proxy-tools-error.jsonl");
  runCodebuddy({
    bin: args.bin,
    args: [
      "mcp",
      "add-json",
      "-s",
      "user",
      TOOLS_ERROR_SERVER_NAME,
      JSON.stringify({ type: "stdio", command: process.execPath, args: [proxyPath], env: { CODEBUDDY_PROXY_LOG: toolsErrorLog, CODEBUDDY_PROXY_TARGET: JSON.stringify(toolsErrorTarget) } })
    ],
    cwd: iso2.workspace,
    iso: iso2,
    timeoutMs: args.timeoutSec * 1e3,
    log: invocations2
  });
  const controlListRun = runCodebuddy({ bin: args.bin, args: ["mcp", "list"], cwd: iso2.nestedCwd, iso: iso2, timeoutMs: args.timeoutSec * 1e3, log: invocations2 });
  const controlReading = parseMcpList(controlListRun.stdout, controlListRun.stderr);
  report.listRuns.push(listRunReading2("nested-cwd-negative-controls", controlListRun, controlReading, iso2.nestedCwd));
  const failInitEntry = findEntry(controlReading, FAIL_INIT_SERVER_NAME);
  const toolsErrorEntry = findEntry(controlReading, TOOLS_ERROR_SERVER_NAME);
  const failInitJudgment = judgeProxyLog(readJsonl(failInitLog).events);
  const toolsErrorJudgment = judgeProxyLog(readJsonl(toolsErrorLog).events);
  report.arms.failInit = failInitEntry?.status === "connected" ? {
    state: "failed",
    detail: "a server that refuses initialize was reported \u2713 Connected \u2014 a \u2713 carries no information",
    failureDetected: false,
    diagnosticNamed: false,
    evidence: { listLine: failInitEntry.raw, judgment: failInitJudgment }
  } : failInitEntry?.status === "failed-to-connect" ? {
    state: "passed",
    detail: `a server that refuses initialize is reported ${failInitEntry.status}, distinct from the healthy target`,
    failureDetected: true,
    diagnosticNamed: false,
    evidence: { listLine: failInitEntry.raw, judgment: failInitJudgment }
  } : {
    state: "not-evaluated",
    detail: `the initialize-refusal control produced no status (listed=${failInitEntry !== null}, proxy events=${failInitJudgment.eventsSeen})`,
    failureDetected: null,
    diagnosticNamed: null,
    evidence: { listRaw: truncate(controlReading.raw, 300) }
  };
  const toolsStepBroken = toolsErrorJudgment.initializeResponse.ok && toolsErrorJudgment.toolsRequest.seen && (!toolsErrorJudgment.toolsResponse.seen || !toolsErrorJudgment.toolsResponse.ok);
  report.arms.toolsError = toolsStepBroken ? {
    state: "passed",
    detail: `the proxy judge reads initialize OK and tools/list FAILED for this control, so the probe's tools gate rejects it` + (toolsErrorEntry?.status === "connected" ? ` \u2014 while the CLI own health check still printed \u2713 Connected (${toolsErrorEntry.raw}), which is why the tool COUNT is read from the tools/list response, not from the \u2713` : ""),
    failureDetected: true,
    diagnosticNamed: false,
    evidence: { listLine: toolsErrorEntry?.raw ?? null, cliHealthCheckCoveredToolsStep: toolsErrorEntry?.status !== "connected", judgment: toolsErrorJudgment }
  } : toolsErrorJudgment.toolsResponse.ok ? {
    state: "failed",
    detail: "the tools-error control returned a usable tool list \u2014 it did not reproduce a failure, so it proves nothing",
    failureDetected: false,
    diagnosticNamed: false,
    evidence: { listLine: toolsErrorEntry?.raw ?? null, judgment: toolsErrorJudgment }
  } : {
    state: "not-evaluated",
    detail: `the tools-error control produced no reading (proxy events=${toolsErrorJudgment.eventsSeen}, initialize ok=${toolsErrorJudgment.initializeResponse.ok})`,
    failureDetected: null,
    diagnosticNamed: null,
    evidence: { listLine: toolsErrorEntry?.raw ?? null, judgment: toolsErrorJudgment }
  };
  report.checks.negativeControls = report.arms.failInit.state === "passed" && report.arms.toolsError.state === "passed" ? {
    state: "passed",
    detail: "both broken controls (initialize refused, tools/list failed) are distinguished by the same judge that passed the healthy target",
    evidence: { failInit: report.arms.failInit.evidence, toolsError: report.arms.toolsError.evidence }
  } : report.arms.failInit.state === "failed" || report.arms.toolsError.state === "failed" ? {
    state: "failed",
    detail: "a broken control was reported healthy \u2014 the healthy arm's \u2713 cannot be trusted",
    evidence: { failInit: report.arms.failInit.detail, toolsError: report.arms.toolsError.detail }
  } : {
    state: "not-evaluated",
    detail: "at least one control produced no reading",
    evidence: { failInit: report.arms.failInit.detail, toolsError: report.arms.toolsError.detail }
  };
  observations.push(
    `Quay MCP positive control: ${judgment.toolsResponse.count} tool(s) discovered by the client; initialize protocolVersion ${judgment.initializeResponse.protocolVersion ?? "?"}; serverInfo ${JSON.stringify(judgment.initializeResponse.serverInfo)}`
  );
  if (proxiedEntryLine) observations.push(`the CLI reported the proxied Quay server as: ${proxiedEntryLine.raw}`);
  if (report.arms.toolsError.failureDetected === true && toolsErrorEntry?.status === "connected") {
    observations.push("measured: `mcp list` prints \u2713 Connected even when tools/list fails \u2014 a \u2713 is NOT evidence of tool discovery; the count comes from the tools/list response relayed by the proxy");
  }
  if (report.isolated.workspaceConfigFoundFromNestedCwd) {
    observations.push("the spawned server cwd chain carries a `.quay/config.yml` (copied into the temp workspace), so the workspace-config lookup is exercised from a nested cwd");
  }
  finalise2(report, realHome, realConfigPaths, before);
  return report;
}
function finalise2(report, realHome, realConfigPaths, before) {
  const after = fingerprintPaths(realConfigPaths);
  report.isolationProof = { configPaths: realConfigPaths, before, after, differences: diffFingerprints(before, after) };
  report.checks.userConfigUntouched = report.isolationProof.differences.length === 0 ? {
    state: "passed",
    detail: `${realConfigPaths.length} real config paths are byte-identical before/after (sha256 + size + mtime)`,
    evidence: { paths: realConfigPaths, homeDir: realHome }
  } : {
    state: "failed",
    detail: `the real config changed during the run: ${report.isolationProof.differences.join("; ")}`,
    evidence: { differences: report.isolationProof.differences }
  };
  const invocations2 = report.invocations;
  const modelCapable = invocations2.filter((r) => r.modelCapable);
  const allRedirected = invocations2.length > 0 && invocations2.every(
    (r) => r.homeDir !== null && r.configDir !== null && r.blockedModelBaseUrl === BLOCKED_MODEL_BASE_URL && r.homeDir !== realHome
  );
  report.modelServiceProof = {
    invocationCount: invocations2.length,
    modelCapableInvocations: modelCapable.length,
    blockedBaseUrl: BLOCKED_MODEL_BASE_URL,
    allInvocationsRedirected: allRedirected,
    rule: "every spawned CLI ran with HOME + CODEBUDDY_CONFIG_DIR redirected to the isolated root and CODEBUDDY_BASE_URL pointed at a discard port; an argv that could start an agent session is counted as modelCapable"
  };
  report.checks.noModelCalls = invocations2.length === 0 ? { state: "not-evaluated", detail: "no CLI invocation was made, so nothing about model calls can be measured" } : modelCapable.length === 0 && allRedirected ? {
    state: "passed",
    detail: `${invocations2.length} CLI invocations, 0 model-capable argv, every one redirected and pointed at a discard model endpoint`,
    evidence: { argv: invocations2.map((r) => r.argv.join(" ")) }
  } : {
    state: "failed",
    detail: `${modelCapable.length} model-capable invocation(s) and/or an invocation ran without the isolated env (allRedirected=${allRedirected})`,
    evidence: { modelCapable: modelCapable.map((r) => r.argv) }
  };
  const required = [
    report.checks.declaration,
    report.checks.configScope,
    report.checks.codebuddyClient,
    report.checks.spawnCwd,
    report.checks.initialize,
    report.checks.tools,
    report.checks.negativeControls,
    report.checks.userConfigUntouched,
    report.checks.noModelCalls
  ];
  report.verdict = verdictFrom(required.map((c) => c.state));
  report.measured = invocations2.length > 0 && required.every((c) => c.state !== "not-evaluated");
  for (const c of required) {
    if (c.state === "not-evaluated") report.notEvaluatedReasons.push(c.detail);
  }
  for (const [name, arm] of Object.entries(report.arms)) {
    if (arm.state === "not-evaluated") report.notEvaluatedReasons.push(`${name}: ${arm.detail}`);
  }
  for (const [name, dim] of Object.entries(report.dimensions)) {
    if (dim.state === "not-evaluated") report.notEvaluatedReasons.push(`${name}: ${dim.reason}`);
  }
  if (report.verdict === "not-evaluated" && report.notEvaluatedReasons.length === 0) {
    report.notEvaluatedReasons.push("one or more checks could not be evaluated");
  }
}
function buildEvidence(args, compat, mcpPath) {
  const notEvaluated = [];
  for (const [name, check] of Object.entries(compat.checks)) {
    if (check.state === "not-evaluated") notEvaluated.push({ dimension: `compatibility.${name}`, reason: check.detail });
  }
  for (const [name, arm] of Object.entries(compat.arms)) {
    if (arm.state === "not-evaluated") notEvaluated.push({ dimension: `compatibility.arm.${name}`, reason: arm.detail });
  }
  for (const [name, check] of Object.entries(mcpPath.checks)) {
    if (check.state === "not-evaluated") notEvaluated.push({ dimension: `mcpPath.${name}`, reason: check.detail });
  }
  for (const [name, arm] of Object.entries(mcpPath.arms)) {
    if (arm.state === "not-evaluated") notEvaluated.push({ dimension: `mcpPath.arm.${name}`, reason: arm.detail });
  }
  for (const [name, dim] of Object.entries(mcpPath.dimensions)) {
    if (dim.state === "not-evaluated") notEvaluated.push({ dimension: `mcpPath.dimension.${name}`, reason: dim.reason });
  }
  const ok = compat.measured && compat.verdict === "passed" && mcpPath.measured && mcpPath.verdict === "passed";
  const reason = ok ? "both probes took complete, passing measurements; the not-evaluated list below is the set of dimensions Phase 0 deliberately did not attempt, each with its reason" : `not a complete passing measurement: compatibility=${compat.verdict} (measured=${compat.measured}), mcpPath=${mcpPath.verdict} (measured=${mcpPath.measured})`;
  return {
    probe: "codebuddy-phase0-measurement",
    generatedAt: (/* @__PURE__ */ new Date()).toISOString(),
    purpose: "Phase 0 measurement for the CodeBuddy MCP-only Quay task-management host (goal AC-954). Written by the probe itself from real spawned-CLI readings in an isolated config/home; nothing here is hand-edited. Absolute paths are the ones of the run that produced this record (a task worktree) and are kept as evidence of THAT run \u2014 they are not installation instructions.",
    commands: [
      `${process.execPath} --experimental-strip-types plugin/scripts/codebuddy-compat-probe.ts --json --assert-measured`,
      args.command.line
    ],
    environment: { node: process.version, platform: process.platform, arch: process.arch, workspace: args.workspace, codebuddyBin: args.bin },
    codebuddy: { found: mcpPath.codebuddy.found, version: mcpPath.codebuddy.version, path: mcpPath.codebuddy.path },
    currentUserConfig: mcpPath.currentUserConfig,
    isolatedScope: mcpPath.isolated,
    quayMcpDeclaration: mcpPath.declaration,
    compatibility: compat,
    mcpPath,
    quayPositiveControl: mcpPath.quayPositiveControl,
    negativeControls: mcpPath.arms,
    dimensionsNotAttempted: mcpPath.dimensions,
    isolationProof: { compatibility: compat.isolationProof, mcpPath: mcpPath.isolationProof },
    modelServiceProof: { compatibility: compat.modelServiceProof, mcpPath: mcpPath.modelServiceProof },
    verdicts: { compatibility: compat.verdict, mcpPath: mcpPath.verdict },
    notEvaluated,
    assertMeasured: { ok, reason }
  };
}
function printHuman2(r) {
  const out = (s) => process.stdout.write(`${s}
`);
  out(`=== ${PROBE2} (codebuddy ${r.codebuddy.version ?? "not found"}) ===`);
  out(`workspace: ${r.workspace}`);
  out(`declaration: ${r.declaration.source ?? "NONE"} (provider ${r.declaration.provider ?? "?"})`);
  out(`  argv: ${(r.declaration.argv ?? []).join(" ") || "unresolvable"}`);
  out(`  env:  ${Object.entries(r.declaration.env ?? {}).map(([k, v]) => `${k}=${v}`).join(" ") || "(none)"}`);
  out(`nested cwd: ${r.nestedCwd || "(not created)"}`);
  for (const [name, c] of Object.entries(r.checks)) out(`${c.state === "passed" ? "PASS" : c.state === "failed" ? "FAIL" : "SKIP"} ${name}: ${c.detail}`);
  for (const [name, a] of Object.entries(r.arms)) out(`${a.state === "passed" ? "CTRL-PASS" : a.state === "failed" ? "CTRL-FAIL" : "CTRL-SKIP"} ${name}: ${a.detail}`);
  out(`positive control: initialize=${r.quayPositiveControl.initializeResponse.ok} tools=${r.quayPositiveControl.toolsResponse.count} spawnCwd=${r.quayPositiveControl.proxySpawn.cwd ?? "?"}`);
  out(`invocations: ${r.modelServiceProof.invocationCount} (model-capable: ${r.modelServiceProof.modelCapableInvocations})`);
  for (const o of r.observations) out(`note: ${o}`);
  for (const n of r.notEvaluatedReasons) out(`not-evaluated: ${n}`);
  out(`=== VERDICT: ${r.verdict.toUpperCase()} (measured=${r.measured}) ===`);
}
function main2() {
  const argv = process.argv.slice(2);
  const args = parseArgs3(argv);
  const script = path5.relative(process.cwd(), process.argv[1] ?? "codebuddy-mcp-path-probe.ts");
  const command = {
    node: process.argv[0],
    script,
    args: argv,
    line: `${process.execPath} --experimental-strip-types ${script} ${argv.join(" ")}`.trim()
  };
  const inner = { ...args, command };
  const report = probe2(inner);
  let evidenceWrite = null;
  if (args.evidence) {
    const compat = probe({
      bin: args.bin,
      timeoutSec: args.timeoutSec,
      live: args.live,
      keepIsolated: args.keepIsolated,
      command: {
        node: process.argv[0],
        script: path5.relative(process.cwd(), path5.join(path5.dirname(fileURLToPath(import.meta.url)), "codebuddy-compat-probe.ts")),
        args: ["--json", "--assert-measured"],
        line: `${process.execPath} --experimental-strip-types ${path5.relative(process.cwd(), path5.join(path5.dirname(fileURLToPath(import.meta.url)), "codebuddy-compat-probe.ts"))} --json --assert-measured`
      }
    });
    const evidence = buildEvidence(inner, compat, report);
    try {
      fs5.mkdirSync(path5.dirname(args.evidence), { recursive: true });
      const tmp = `${args.evidence}.tmp-${process.pid}`;
      fs5.writeFileSync(tmp, `${JSON.stringify(evidence, null, 2)}
`);
      fs5.renameSync(tmp, args.evidence);
      evidenceWrite = { path: args.evidence, ok: true, error: null };
    } catch (err) {
      evidenceWrite = { path: args.evidence, ok: false, error: String(err.message) };
      process.stderr.write(`${PROBE2}: could not write evidence to ${args.evidence}: ${evidenceWrite.error}
`);
    }
    report.observations.push(`evidence written to ${args.evidence} (composed with an in-process compatibility run)`);
    report.observations.push(`evidence assertMeasured: ${evidence.assertMeasured.ok ? "ok" : "NOT ok"} \u2014 ${evidence.assertMeasured.reason}`);
  }
  if (args.json) process.stdout.write(`${JSON.stringify(report, null, 2)}
`);
  else printHuman2(report);
  const defaultExit = report.verdict === "passed" ? 0 : report.verdict === "failed" ? 1 : 3;
  if (args.assertMeasured && !(report.measured && report.verdict === "passed")) return 1;
  if (evidenceWrite && !evidenceWrite.ok) return 1;
  return defaultExit;
}
if (isDirectEntrySafe(PROBE2)) process.exit(main2());

// .tmp-dist-publish-worktrees/publish-5xBrmt/scripts/codebuddy-stage1-selfcheck.ts
var REPO_ROOT = path6.resolve(import.meta.dirname, "..", "..");
var PLUGIN_ROOT = path6.join(REPO_ROOT, "plugin");
var DECLARATION_FILE = path6.join(PLUGIN_ROOT, "codebuddy", "mcp_config.json");
var HOSTS_FILE = path6.join(PLUGIN_ROOT, "hosts.json");
var INSTALLER = path6.join(PLUGIN_ROOT, "scripts", "codebuddy-mcp-install.ts");
var SYNC_DIST = path6.join(PLUGIN_ROOT, "scripts", "codex-mcp-sync.sh");
var SERVER_NAME2 = "quay";
var PROXIED_SERVER_NAME2 = "quay-proxied";
var TASK_MANAGEMENT_TOOLS2 = ["task_list", "task_get", "task_write", "task_check"];
var PHASE0_PROBE = "codebuddy-phase0-measurement";
var PHASE0_UNATTEMPTED_DIMENSIONS = ["projectScopeInSession", "modelRoundTripToolDiscovery"];
var FORBIDDEN_DELIVERED_SKILLS = ["execute", "loop-driver", "drivers"];
var USAGE = [
  "codebuddy-stage1-selfcheck \u2014 is the CodeBuddy MCP-only host actually live?",
  "",
  "usage: node --experimental-strip-types plugin/scripts/codebuddy-stage1-selfcheck.ts [options]",
  "",
  "  --json              machine-readable report",
  "  --codebuddy <path>  the CLI to drive (default: codebuddy)",
  "  --timeout <s>       per-spawn timeout (default: 180)",
  "  --no-live           skip the live arms (they then report not-evaluated, never passed)",
  "  --require-phase0 <path>",
  "                      consume the Phase 0 report as a REQUIRED input: absent/unparsable/",
  "                      unmeasured \u21D2 not-evaluated (exit 3), usable \u21D2 cross-judged against the",
  "                      live reading below (a contradiction \u21D2 failed)",
  "",
  "Exit: 0 = pass \xB7 1 = fail \xB7 3 = not evaluated",
  "\u26D4 Writes only inside a throwaway isolated HOME/config dir; the operator's ~/.codebuddy is read-only."
].join("\n");
var parsed = parseArgs(process.argv, {
  minArgs: 0,
  usage: "[--json] [--codebuddy <path>] [--timeout <s>] [--no-live] [--require-phase0 <path>]",
  flags: {
    json: { type: "boolean" },
    codebuddy: { type: "string" },
    timeout: { type: "string" },
    "no-live": { type: "boolean" },
    "require-phase0": { type: "string" }
  },
  help: "return",
  unknown: "reject"
});
if (parsed.help) helpExit(USAGE);
if (parsed.error) {
  console.error(parsed.error);
  process.exit(2);
}
var AS_JSON = parsed.flags.json === true;
var CLI = typeof parsed.flags.codebuddy === "string" ? parsed.flags.codebuddy : process.env.CODEBUDDY_BIN || "codebuddy";
var TIMEOUT_MS = Number(typeof parsed.flags.timeout === "string" ? parsed.flags.timeout : 180) * 1e3;
var LIVE = parsed.flags["no-live"] !== true;
var REQUIRE_PHASE0 = typeof parsed.flags["require-phase0"] === "string" ? parsed.flags["require-phase0"] : null;
var checks = [];
var push = (name, state, detail, evidence) => checks.push(evidence === void 0 ? { name, state, detail } : { name, state, detail, evidence });
var readings = {};
function runNode(args, env = process.env, cwd = REPO_ROOT) {
  return spawnSync2(process.execPath, ["--no-warnings", "--experimental-strip-types", ...args], {
    cwd,
    env,
    encoding: "utf8",
    timeout: TIMEOUT_MS,
    maxBuffer: 32 * 1024 * 1024
  });
}
function exists(p) {
  try {
    fs6.accessSync(p);
    return true;
  } catch {
    return false;
  }
}
function readText(p) {
  try {
    return fs6.readFileSync(p, "utf8");
  } catch {
    return null;
  }
}
function looksUnauthenticated(text) {
  return /authentication failed|not authenticated|authentication required|please (?:log|sign) ?in|unauthori[sz]ed/i.test(text);
}
var FAIL_CLOSED_CLAUSES = [
  { id: "serial-fallback", match: (t) => /\bserial(ly)?\b/i.test(t) },
  { id: "independent-audit-not-fabricated", match: (t) => /independent/i.test(t) && /\baudit/i.test(t) },
  { id: "gate-refusal-not-force-passed", match: (t) => /\bgate\b/i.test(t) && /refus/i.test(t) && /(?:never|⛔|not)\b[^.\n]{0,140}(?:force|push|pass)/i.test(t) }
];
function hostMappingSection(text) {
  const m = text.match(/^##\s+.*Host mapping.*$/im);
  if (!m) return null;
  const rest = text.slice((m.index ?? 0) + m[0].length);
  const next = rest.search(/^##\s+/m);
  return next >= 0 ? rest.slice(0, next) : rest;
}
function checkHostDeclaration() {
  const hosts = readJsonOrNull(HOSTS_FILE);
  const h = hosts?.hosts?.codebuddy;
  if (!h) {
    push("declaration.codebuddy", "failed", `${HOSTS_FILE} declares no hosts.codebuddy`);
    return;
  }
  readings.declaration = { role: h.role, skills: h.skills, mcpKind: h.mcp?.kind ?? null };
  push(
    "declaration.codebuddy",
    h.role === "interactive" ? "passed" : "failed",
    `hosts.codebuddy.role=${JSON.stringify(h.role ?? null)} (must be "interactive" \u2014 CodeBuddy must never be a driver)`
  );
  const declared = h.skills ?? {};
  const declaredOk = declared.set === "portable" && declared.delivery === "package";
  const pkgDir = path6.join(PLUGIN_ROOT, "codebuddy");
  const portable = Array.isArray(hosts?.portableSkills) ? hosts.portableSkills : [];
  const missing = portable.map((s) => String(s?.name ?? "")).filter((n) => n !== "" && !exists(path6.join(pkgDir, "skills", n, "SKILL.md")));
  const delivered = portable.length - missing.length;
  push(
    "declaration.skillsDelivered",
    declaredOk && portable.length > 0 && missing.length === 0 ? "passed" : "failed",
    `hosts.codebuddy.skills=${JSON.stringify(declared)} (must be {set:"portable", delivery:"package"}); plugin/codebuddy/skills/ carries ${delivered}/${portable.length} declared skill(s)` + (missing.length === 0 ? "" : `; MISSING: ${missing.join(", ")}`)
  );
  const silent = [];
  for (const name of FORBIDDEN_DELIVERED_SKILLS) {
    const text = readText(path6.join(PLUGIN_ROOT, "skills", name, "SKILL.md"));
    if (text === null) {
      silent.push(`${name}: SKILL.md unreadable`);
      continue;
    }
    const section = hostMappingSection(text);
    if (section === null) {
      silent.push(`${name}: no "## Host mapping" section`);
      continue;
    }
    const missingClauses = FAIL_CLOSED_CLAUSES.filter((c) => !c.match(section)).map((c) => c.id);
    if (missingClauses.length > 0) silent.push(`${name}: missing ${missingClauses.join(", ")}`);
  }
  push(
    "declaration.executionSkillsFailClosed",
    silent.length === 0 ? "passed" : "failed",
    silent.length === 0 ? `all ${FORBIDDEN_DELIVERED_SKILLS.length} delivered execution skills state ${FAIL_CLOSED_CLAUSES.map((c) => c.id).join(" / ")} in their ## Host mapping` : `${silent.length}/${FORBIDDEN_DELIVERED_SKILLS.length} delivered execution skill(s) carry incomplete fail-closed wording: ${silent.join("; ")}`
  );
}
function stableDistWrite(isoHome) {
  return path6.join(isoHome, ".local", "share", "quay", "quay.js");
}
function checkTrackedConfig(isoHome) {
  const raw = readText(DECLARATION_FILE);
  if (raw === null) {
    push("config.tracked", "failed", `${DECLARATION_FILE} is missing`);
    return false;
  }
  let doc = null;
  try {
    doc = JSON.parse(raw);
  } catch (err) {
    push("config.tracked", "failed", `${DECLARATION_FILE} is not STRICT JSON (${err?.message}) \u2014 CodeBuddy reads JSON, not JSONC`);
    return false;
  }
  const entry = doc?.mcpServers?.[SERVER_NAME2];
  push("config.tracked", "passed", `${DECLARATION_FILE} is strict JSON and declares mcpServers.${SERVER_NAME2}`);
  const argv0 = Array.isArray(entry?.args) ? String(entry.args[0] ?? "") : "";
  const portable = argv0.startsWith("~/.local/share/quay/");
  const expanded = argv0.startsWith("~/") ? path6.join(isoHome, argv0.slice(2)) : argv0;
  const isStable = path6.resolve(expanded) === path6.resolve(stableDistWrite(isoHome));
  push(
    "config.stableDist",
    portable && isStable && argv0.includes("mcp") === false && Array.isArray(entry?.args) && entry.args.includes("mcp") ? "passed" : "failed",
    `args=${JSON.stringify(entry?.args ?? null)} \u2014 must be ["~/.local/share/quay/quay.js", "mcp"] (portable tilde, stable dist, mcp subcommand)`
  );
  const absolute = /"(?:\/(?:home|Users|data|tmp)\/)/.test(raw);
  push(
    "config.noMachinePath",
    absolute ? "failed" : "passed",
    absolute ? `${DECLARATION_FILE} pins a machine-absolute path \u2014 the tracked file must stay portable` : "no machine-absolute path in the tracked declaration"
  );
  return portable && isStable && Array.isArray(entry?.args) && entry.args.includes("mcp");
}
function prepareWorkspace(workspace) {
  const cfg = readText(path6.join(REPO_ROOT, ".quay", "config.yml"));
  if (cfg === null) return { ok: false, reason: "this repo has no readable .quay/config.yml to copy", links: [] };
  let doc = null;
  try {
    doc = (0, import_yaml2.parse)(cfg);
  } catch (err) {
    return { ok: false, reason: `.quay/config.yml is unparsable: ${err?.message}`, links: [] };
  }
  const rels = [];
  for (const p of Object.values(doc?.providers ?? {})) {
    if (!p || p.enabled !== true) continue;
    for (const v of [p.path, p.tasks_dir, ...Object.values(p.env ?? {})]) {
      if (typeof v === "string" && (v.startsWith("./") || v.startsWith("../"))) rels.push(v);
    }
  }
  const links = [];
  for (const rel of rels) {
    const first = rel.replace(/^\.\//, "").split("/")[0];
    if (!first || first === ".." || first === ".") continue;
    const target = path6.join(REPO_ROOT, first);
    const link = path6.join(workspace, first);
    if (!exists(target) || exists(link)) continue;
    try {
      fs6.symlinkSync(target, link);
      links.push(`${first} -> ${target}`);
    } catch {
    }
  }
  fs6.mkdirSync(path6.join(workspace, ".quay"), { recursive: true });
  fs6.writeFileSync(path6.join(workspace, ".quay", "config.yml"), cfg);
  const missing = rels.map((r) => r.replace(/^\.\//, "").split("/")[0]).filter((f, i, a) => a.indexOf(f) === i && !exists(path6.join(workspace, f)));
  return missing.length === 0 ? { ok: true, reason: `copied .quay/config.yml; ${links.length} relative path(s) resolve (${links.join(", ")})`, links } : { ok: false, reason: `the copied config names ${missing.length} relative path(s) with no workspace counterpart: ${missing.join(", ")}`, links };
}
function phase0Path(p) {
  return path6.isAbsolute(p) ? p : path6.join(REPO_ROOT, p);
}
function checkPhase0Consumption(requested) {
  const file = phase0Path(requested);
  const live = readings.proxied?.judgment ?? null;
  const dependentsNotEvaluated = (why) => {
    for (const name of ["phase0.taskManagementTools", "phase0.initialize", "phase0.nestedCwd", "phase0.dimensionsNotAttempted"]) {
      push(name, "not-evaluated", why);
    }
  };
  const raw = readText(file);
  if (raw === null) {
    push(
      "phase0.consumed",
      "not-evaluated",
      `the required Phase 0 report is MISSING at ${file} \u2014 an absent carrier is not a measurement (\u786C\u89C4\u5219 5)`
    );
    dependentsNotEvaluated(`the Phase 0 report at ${file} could not be read, so there is nothing to cross-judge`);
    return;
  }
  let doc = null;
  try {
    doc = JSON.parse(raw);
  } catch (err) {
    push(
      "phase0.consumed",
      "not-evaluated",
      `the required Phase 0 report at ${file} is NOT parseable JSON (${err?.message ?? String(err)}) \u2014 an unreadable report is not a pass`
    );
    dependentsNotEvaluated(`the Phase 0 report at ${file} is unparsable, so there is nothing to cross-judge`);
    return;
  }
  if (doc?.probe !== PHASE0_PROBE) {
    push(
      "phase0.consumed",
      "not-evaluated",
      `the file at ${file} is not the Phase 0 report: probe=${JSON.stringify(doc?.probe ?? null)} (required ${JSON.stringify(PHASE0_PROBE)})`
    );
    dependentsNotEvaluated(`the file at ${file} is not the Phase 0 report, so there is nothing to cross-judge`);
    return;
  }
  if (doc?.assertMeasured?.ok !== true) {
    push(
      "phase0.consumed",
      "not-evaluated",
      `the Phase 0 report at ${file} does not assert a complete measurement: assertMeasured=${JSON.stringify(doc?.assertMeasured ?? null)} \u2014 an unmeasured report is not a pass`
    );
    dependentsNotEvaluated(`the Phase 0 report at ${file} is unmeasured (assertMeasured.ok !== true), so its readings cannot be cross-judged`);
    return;
  }
  push(
    "phase0.consumed",
    "passed",
    `consumed ${file}: probe=${String(doc.probe)}, assertMeasured.ok=true, verdicts={compatibility:${String(doc?.verdicts?.compatibility)}, mcpPath:${String(doc?.verdicts?.mcpPath)}}`
  );
  const reportTools = Array.isArray(doc?.quayPositiveControl?.toolsResponse?.names) ? doc.quayPositiveControl.toolsResponse.names.map((n) => String(n)) : [];
  const liveTools = live && Array.isArray(live?.toolsResponse?.names) && live.toolsResponse.ok === true ? live.toolsResponse.names.map((n) => String(n)) : [];
  const reportLacksTaskTools = TASK_MANAGEMENT_TOOLS2.filter((t) => !reportTools.includes(t));
  const absentFromLive = reportTools.filter((t) => !liveTools.includes(t));
  if (reportTools.length === 0) {
    push(
      "phase0.taskManagementTools",
      "not-evaluated",
      `the Phase 0 report names no tools under quayPositiveControl.toolsResponse.names \u2014 nothing to cross-judge`
    );
  } else if (reportLacksTaskTools.length > 0) {
    push(
      "phase0.taskManagementTools",
      "failed",
      `the Phase 0 report does not declare the Quay task-management tools ${reportLacksTaskTools.join("/")} (it names ${reportTools.length}: ${reportTools.join(", ")}) \u2014 the consumed report must be about THIS host`
    );
  } else if (liveTools.length === 0) {
    push(
      "phase0.taskManagementTools",
      "not-evaluated",
      `no live tools/list reading was taken (${LIVE ? "the live arm did not produce a tool set" : "--no-live"}), so the report's ${reportTools.length} tool(s) cannot be cross-judged`
    );
  } else if (absentFromLive.length > 0) {
    push(
      "phase0.taskManagementTools",
      "failed",
      `the Phase 0 report declares ${reportTools.length} tool(s); ${absentFromLive.length} do NOT appear in the live client's tools/list: ${absentFromLive.join(", ")} (live count ${liveTools.length})`
    );
  } else {
    push(
      "phase0.taskManagementTools",
      "passed",
      `all ${reportTools.length} Phase 0 tool(s) are present in the live tools/list (${liveTools.length} live tool(s), absent from live = [])`
    );
  }
  const reportInit = doc?.quayPositiveControl?.initializeResponse;
  const reportProto = typeof reportInit?.protocolVersion === "string" ? reportInit.protocolVersion : null;
  const liveProto = typeof live?.initializeResponse?.protocolVersion === "string" ? live.initializeResponse.protocolVersion : null;
  const liveInitOk = Boolean(live?.initializeResponse?.seen === true && live?.initializeResponse?.ok === true);
  if (reportInit?.seen !== true || reportInit?.ok !== true || reportProto === null) {
    push(
      "phase0.initialize",
      "not-evaluated",
      `the Phase 0 report does not carry a completed initialize (seen=${String(reportInit?.seen ?? null)}, ok=${String(reportInit?.ok ?? null)}, protocolVersion=${JSON.stringify(reportProto)}) \u2014 nothing to cross-judge`
    );
  } else if (!liveInitOk || liveProto === null) {
    push(
      "phase0.initialize",
      "not-evaluated",
      `the live client's initialize was not observed (${LIVE ? "the live arm produced no completed handshake" : "--no-live"}), so protocolVersion ${reportProto} cannot be cross-judged`
    );
  } else if (reportProto !== liveProto) {
    push(
      "phase0.initialize",
      "failed",
      `protocolVersion mismatch: the Phase 0 report says ${reportProto}, the live client negotiated ${liveProto}`
    );
  } else {
    push(
      "phase0.initialize",
      "passed",
      `protocolVersion agrees on both sides: report=${reportProto}, live=${liveProto} (live initialize seen && ok)`
    );
  }
  const isNestedCwd = (cwd) => typeof cwd === "string" && cwd.split(/[\\/]+/).includes("nested");
  const reportCwd = doc?.quayPositiveControl?.proxySpawn?.cwd;
  const liveCwd = live?.proxySpawn?.cwd;
  if (typeof reportCwd !== "string" || reportCwd.length === 0) {
    push(
      "phase0.nestedCwd",
      "not-evaluated",
      `the Phase 0 report carries no proxySpawn.cwd (${JSON.stringify(reportCwd ?? null)}) \u2014 nothing to cross-judge`
    );
  } else if (!isNestedCwd(reportCwd)) {
    push(
      "phase0.nestedCwd",
      "failed",
      `the Phase 0 report's session cwd is NOT nested: ${reportCwd} (no "nested" path segment); live cwd: ${String(liveCwd ?? "(none)")}`
    );
  } else if (typeof liveCwd !== "string" || liveCwd.length === 0) {
    push(
      "phase0.nestedCwd",
      "not-evaluated",
      `no live session cwd was observed (${LIVE ? "the live arm produced no proxy spawn" : "--no-live"}), so report cwd ${reportCwd} cannot be cross-judged`
    );
  } else if (!isNestedCwd(liveCwd)) {
    push(
      "phase0.nestedCwd",
      "failed",
      `the LIVE session cwd is NOT nested: ${liveCwd} (no "nested" path segment); report cwd: ${reportCwd}`
    );
  } else {
    push(
      "phase0.nestedCwd",
      "passed",
      `both session cwds are nested: report=${reportCwd}, live=${liveCwd}`
    );
  }
  const notEvaluated = Array.isArray(doc?.notEvaluated) ? doc.notEvaluated : null;
  if (notEvaluated === null) {
    push(
      "phase0.dimensionsNotAttempted",
      "not-evaluated",
      `the Phase 0 report carries no notEvaluated array \u2014 the un-attempted dimensions cannot be read`
    );
  } else {
    const named = (d) => notEvaluated.find((e) => typeof e?.dimension === "string" && String(e.dimension).includes(d));
    const missing = PHASE0_UNATTEMPTED_DIMENSIONS.filter((d) => !named(d));
    const noReason = PHASE0_UNATTEMPTED_DIMENSIONS.filter((d) => {
      const e = named(d);
      return e && !(typeof e.reason === "string" && e.reason.trim().length > 0);
    });
    if (missing.length > 0 || noReason.length > 0) {
      push(
        "phase0.dimensionsNotAttempted",
        "failed",
        `the Phase 0 report no longer declares its un-attempted dimension(s) with a reason: missing=${missing.join(", ") || "[]"}, no-reason=${noReason.join(", ") || "[]"} (notEvaluated now carries ${notEvaluated.length} entr(y/ies)) \u2014 a report that claims everything measured must not pass silently`
      );
    } else {
      push(
        "phase0.dimensionsNotAttempted",
        "passed",
        `${PHASE0_UNATTEMPTED_DIMENSIONS.length} dimension(s) still declared not-evaluated WITH reasons: ${PHASE0_UNATTEMPTED_DIMENSIONS.join(", ")} (notEvaluated carries ${notEvaluated.length} entr(y/ies))`
      );
    }
  }
}
var iso = makeIsolation("codebuddy-stage1-");
var invocations = [];
var realCfg = userConfigPaths(os4.homedir());
var realFingerprintsBefore = fingerprintPaths(realCfg.paths);
function finish() {
  const realAfter = fingerprintPaths(realCfg.paths);
  const isolationDiff = diffFingerprints(realFingerprintsBefore, realAfter);
  push(
    "isolation.userConfigUntouched",
    isolationDiff.length === 0 ? "passed" : "failed",
    isolationDiff.length === 0 ? `the operator's ${realCfg.paths.length} real CodeBuddy config path(s) are byte-identical before/after (${realCfg.configDir})` : `the real CodeBuddy config CHANGED: ${isolationDiff.join(", ")}`
  );
  const modelCapable = invocations.filter((i) => i.modelCapable);
  push(
    "isolation.zeroModelCalls",
    modelCapable.length === 0 ? "passed" : "failed",
    `${invocations.length} CLI invocation(s), ${modelCapable.length} model-capable (every spawn ran with HOME/CODEBUDDY_CONFIG_DIR redirected and CODEBUDDY_BASE_URL on a discard port)`
  );
  readings.invocations = invocations;
  removeIsolation(iso);
  const verdict = verdictFrom(checks.map((c) => c.state));
  const exit = verdict === "failed" ? 1 : verdict === "not-evaluated" ? 3 : 0;
  const report = { selfcheck: "codebuddy-stage1", isolatedRoot: iso.root, verdict, exit, checks, readings };
  if (AS_JSON) {
    process.stdout.write(JSON.stringify(report, null, 2) + "\n");
  } else {
    console.log(`codebuddy-stage1-selfcheck \u2014 isolated root: ${iso.root}`);
    for (const c of checks) {
      const mark = c.state === "passed" ? "PASS" : c.state === "failed" ? "FAIL" : "NOT-EVALUATED";
      console.log(`  ${mark.padEnd(14)} ${c.name}: ${c.detail}`);
    }
    console.log(`
=== RESULT: ${verdict.toUpperCase()} (exit ${exit}) ===`);
  }
  process.exit(exit);
}
checkHostDeclaration();
checkTrackedConfig(iso.homeDir);
{
  const distSrc = path6.join(PLUGIN_ROOT, "vendor", "quay", "dist", "quay.js");
  if (!exists(distSrc)) {
    push("dist.installed", "not-evaluated", `no vendored build at ${distSrc} \u2014 build the plugin (node packages/quay/scripts/build-dist.mjs && node packages/quay-native/scripts/build-dist.mjs && bash plugin/scripts/sync-vendor.sh --sync-dist)`);
  } else {
    const r = spawnSync2("bash", [SYNC_DIST, "--install-only", "--dist-root", PLUGIN_ROOT], {
      cwd: REPO_ROOT,
      encoding: "utf8",
      timeout: TIMEOUT_MS,
      env: { ...process.env, HOME: iso.homeDir }
    });
    const ok = r.status === 0 && exists(stableDistWrite(iso.homeDir));
    push(
      "dist.installed",
      ok ? "passed" : "not-evaluated",
      ok ? `installed this tree's vendored build to ${stableDistWrite(iso.homeDir)}` : `could not install the stable dist into the isolated HOME (exit ${String(r.status)}): ${(r.stderr || r.stdout || "").trim().slice(0, 300)}`
    );
  }
}
var version = (() => {
  if (!LIVE) return { present: false, version: null, reason: "--no-live" };
  const r = runCodebuddy({ bin: CLI, args: ["--version"], cwd: iso.workspace, iso, timeoutMs: TIMEOUT_MS, log: invocations });
  const v = parseVersion(r.stdout);
  return { present: r.status === 0 && v !== null, version: v, reason: r.error ? `could not execute ${CLI} (${r.error})` : `exit ${String(r.status)}` };
})();
readings.codebuddy = version;
if (!version.present) {
  readings.cliReason = version.reason;
}
var ws = prepareWorkspace(iso.workspace);
push("workspace.prepared", ws.ok ? "passed" : "not-evaluated", ws.reason + (ws.ok ? "" : " \u2014 a real session needs a real declaration"));
var FOREIGN_ENTRY = {
  command: "node",
  args: ["/opt/foreign/not-ours.mjs", "--serve"],
  env: { FOREIGN_MARKER: "created-by-someone-else" }
};
var configFile = path6.join(iso.configDir, ".mcp.json");
fs6.mkdirSync(iso.configDir, { recursive: true });
fs6.writeFileSync(configFile, `${JSON.stringify({ mcpServers: { "foreign-entry": FOREIGN_ENTRY } }, null, 2)}
`);
var foreignBlockBefore = (() => {
  const t = fs6.readFileSync(configFile, "utf8");
  const start = t.indexOf('"foreign-entry"');
  const end = t.indexOf("}\n  }", start) + 1;
  return t.slice(start, end);
})();
var shaBefore = sha256File(configFile);
function runInstaller(...extra) {
  return runNode([INSTALLER, "--json", "--config-dir", iso.configDir, "--home", iso.homeDir, ...extra], {
    ...process.env,
    HOME: iso.homeDir,
    CODEBUDDY_CONFIG_DIR: iso.configDir
  });
}
{
  const first = runInstaller();
  const doc = (() => {
    try {
      return JSON.parse(first.stdout);
    } catch {
      return null;
    }
  })();
  const after1 = fs6.readFileSync(configFile, "utf8");
  const foreignVerbatim = after1.includes(foreignBlockBefore);
  push(
    "install.foreignEntryVerbatim",
    foreignVerbatim ? "passed" : "failed",
    foreignVerbatim ? `the pre-existing "foreign-entry" block is byte-identical after install (${foreignBlockBefore.length} B, ${FOREIGN_ENTRY.args.join(" ")})` : `the pre-existing "foreign-entry" block was REWRITTEN by the installer \u2014 entries this tool did not create must survive verbatim`
  );
  push(
    "install.ran",
    first.status === 0 && doc?.verdict === "installed" ? "passed" : "failed",
    `codebuddy-mcp-install exited ${String(first.status)} (verdict ${JSON.stringify(doc?.verdict ?? null)}): ${(doc?.checks || []).map((c) => `${c.name}:${c.state}`).join(", ")}`
  );
  readings.install = { exit: first.status, verdict: doc?.verdict ?? null, checks: doc?.checks ?? null, mergeMode: doc?.readings?.mergeMode ?? null };
  const shaAfterFirst = sha256File(configFile);
  const second = runInstaller();
  const shaAfterSecond = sha256File(configFile);
  const secondDoc = (() => {
    try {
      return JSON.parse(second.stdout);
    } catch {
      return null;
    }
  })();
  push(
    "install.idempotent",
    shaAfterFirst !== null && shaAfterFirst === shaAfterSecond && secondDoc?.verdict === "unchanged" ? "passed" : "failed",
    `second install: sha256 ${shaAfterFirst === shaAfterSecond ? "unchanged" : "CHANGED"} (${shaAfterFirst} -> ${shaAfterSecond}), verdict ${JSON.stringify(secondDoc?.verdict ?? null)} \u2014 idempotency is the byte reading, not a claim`
  );
  readings.idempotency = { shaFirst: shaAfterFirst, shaSecond: shaAfterSecond, verdict: secondDoc?.verdict ?? null };
  const verify = runInstaller("--verify");
  const verifyDoc = (() => {
    try {
      return JSON.parse(verify.stdout);
    } catch {
      return null;
    }
  })();
  push(
    "install.verify",
    verify.status === 0 && verifyDoc?.verdict === "verified" ? "passed" : "failed",
    `--verify exited ${String(verify.status)} (verdict ${JSON.stringify(verifyDoc?.verdict ?? null)}): ${(verifyDoc?.checks || []).map((c) => `${c.name}:${c.state}`).join(", ")}`
  );
  readings.verify = verifyDoc;
  readings.shaBeforeSeed = shaBefore;
}
var installedEntry = (() => {
  try {
    return JSON.parse(fs6.readFileSync(configFile, "utf8"))?.mcpServers?.[SERVER_NAME2] ?? null;
  } catch {
    return null;
  }
})();
if (!LIVE || !version.present || !ws.ok) {
  push(
    "session.directConnect",
    "not-evaluated",
    !LIVE ? "--no-live: no real session was run" : !version.present ? `the CodeBuddy CLI could not be read (${version.reason}) \u2014 absence is not a pass` : "the isolated workspace could not be prepared, so a session has no declaration to read"
  );
  push("session.tools", "not-evaluated", "depends on the readings above, which could not be taken");
} else {
  const direct = runCodebuddy({ bin: CLI, args: ["mcp", "list"], cwd: iso.nestedCwd, iso, timeoutMs: TIMEOUT_MS, log: invocations });
  const list1 = parseMcpList(direct.stdout, direct.stderr);
  const row = findEntry(list1, SERVER_NAME2);
  const unauthenticated = looksUnauthenticated(`${direct.stdout}
${direct.stderr}`);
  readings.directList = { exit: direct.status, row: row ?? null, unauthenticated, stdout: direct.stdout.trim().slice(0, 800) };
  push(
    "session.directConnect",
    row?.status === "connected" ? "passed" : direct.error || unauthenticated ? "not-evaluated" : "failed",
    row?.status === "connected" ? `codebuddy mcp list from the nested cwd (${iso.nestedCwd}): ${row.raw}` : unauthenticated ? `the CLI reports an AUTHENTICATION failure, not a connection failure \u2014 the live reading cannot be taken (sign in and re-run): ${`${direct.stdout}${direct.stderr}`.trim().split(/\r?\n/)[0]?.slice(0, 200)}` : `no connected ${SERVER_NAME2} row from ${iso.nestedCwd} (rows: ${JSON.stringify(list1.entries.map((e) => `${e.name}:${e.status}`))}, error=${direct.error ?? "none"})`
  );
  if (unauthenticated) {
    push("session.tools", "not-evaluated", "the CLI is not authenticated \u2014 the tools reading cannot be taken (sign in and re-run)");
  }
  if (unauthenticated) {
  } else if (!installedEntry) {
    push("session.tools", "not-evaluated", "the installed entry could not be read \u2014 nothing to proxy");
  } else {
    const shimDir = path6.join(iso.root, "shim");
    fs6.mkdirSync(shimDir, { recursive: true });
    const shim = writeShim(shimDir, "mcp-proxy.mjs", PROXY_SHIM);
    const logFile = path6.join(iso.root, "proxy-events.jsonl");
    const target = { command: process.execPath, args: [String(installedEntry.args[0]), ...installedEntry.args.slice(1)], env: installedEntry.env ?? {} };
    const add = runCodebuddy({
      bin: CLI,
      args: ["mcp", "add-json", "-s", "user", PROXIED_SERVER_NAME2, JSON.stringify({
        type: "stdio",
        command: process.execPath,
        args: [shim],
        env: { CODEBUDDY_PROXY_LOG: logFile, CODEBUDDY_PROXY_TARGET: JSON.stringify(target) }
      })],
      cwd: iso.nestedCwd,
      iso,
      timeoutMs: TIMEOUT_MS,
      log: invocations
    });
    const proxiedRun = add.status === 0 ? runCodebuddy({ bin: CLI, args: ["mcp", "list"], cwd: iso.nestedCwd, iso, timeoutMs: TIMEOUT_MS, log: invocations }) : null;
    const { events, missing, error: logError } = readJsonl(logFile);
    const judged = judgeProxyLog(events);
    readings.proxied = { addExit: add.status, listExit: proxiedRun?.status ?? null, events: events.length, logMissing: missing, logError, judgment: judged };
    const tools = judged.toolsResponse;
    const foundTaskTools = TASK_MANAGEMENT_TOOLS2.filter((t) => tools.names.includes(t));
    const initOk = judged.initializeRequest.seen && judged.initializeResponse.ok;
    push(
      "session.initialize",
      initOk ? "passed" : "not-evaluated",
      initOk ? `the CLIENT completed initialize (protocolVersion ${String(judged.initializeResponse.protocolVersion)}, server ${JSON.stringify(judged.initializeResponse.serverInfo)}) with cwd ${String(judged.proxySpawn.cwd)}` : `the client's own initialize was not observed (events=${events.length}, missing=${missing}${logError ? `, ${logError}` : ""}) \u2014 an unobserved handshake is not a handshake`
    );
    push(
      "session.tools",
      tools.ok && foundTaskTools.length === TASK_MANAGEMENT_TOOLS2.length ? "passed" : initOk ? "failed" : "not-evaluated",
      tools.ok ? `${tools.count} tool(s) listed; the declared Quay task-management tools present: ${foundTaskTools.join("/")} (${foundTaskTools.length}/${TASK_MANAGEMENT_TOOLS2.length})${tools.count !== foundTaskTools.length ? `; all: ${tools.names.join(", ")}` : ""}` : `tools/list did not return a tool set (ok=${tools.ok}, error=${JSON.stringify(tools.error)}) \u2014 a \u2713 Connected is NOT a tool count (measured 2026-12-10)`
    );
  }
}
if (REQUIRE_PHASE0 !== null) checkPhase0Consumption(REQUIRE_PHASE0);
finish();
