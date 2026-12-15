/* -----------------------------------------------------------------------------
 * The Cyberiada State Machine JavaScript Library
 *
 * The EXT-ARCH rules: the architecture documents
 *
 * Copyright (C) 2026 Alexey Fedoseev <aleksey@fedoseev.net>
 *
 * This program is free software; you can redistribute it and/or
 * modify it under the terms of the GNU Lesser General Public
 * License as published by the Free Software Foundation; either
 * version 3 of the License, or (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the GNU
 * Lesser General Public License for more details.
 *
 * You should have received a copy of the GNU Lesser General Public License
 * along with this program. If not, see https://www.gnu.org/licenses/
 *
 * ----------------------------------------------------------------------------- */

import { ERROR, WARNING } from './findings';
import {
  Architecture,
  ArchNode,
  Comment,
  Connection,
  Element,
  iterArchNodes,
  Junction,
  Level,
  META_NAME,
  Point,
  Port,
  Rect,
  Vertex,
} from './model';
import { Context, declare, rule } from './rules';
import { pyStr, repr } from './util';

// The rules apply to an architecture only (VALIDATOR-SPEC 9): the model recognises the gFormat
// value (Document.isArchitecture), the rules return at once otherwise.
declare(
  'arch-format',
  'CGML-ARCH-3.1-1',
  3,
  ERROR,
  'the gFormat value selects the EXT-ARCH rules',
  'recognised by the model (Document.isArchitecture), never reported',
);

const FORMAL_NAME_RE = /^[A-Za-z_][A-Za-z_0-9]*\n?$/;
const TIME_RE = /^[0-9]+(\.[0-9]+)? [pnumkMG]?s\n?$/;
const TYPE_RECORD = 'type';
const RUN_RECORD = 'run';
const REFERENCE_RECORD = 'architecture';
const LEVEL_RECORD = 'level';
const TIME_RECORD = 'time';
const LABEL_RECORD = 'label';
const NOT_ELEMENT_RECORDS = [LEVEL_RECORD, TIME_RECORD, LABEL_RECORD];
const STATE_MACHINE_PARAMS = ['standardVersion', 'transitionOrder', 'eventPropagation', 'type'];
const BORDER_TOLERANCE = 0.01; // the coordinate tolerance of the suite
const FORMAL = 'formal';

function arch(ctx: Context): boolean {
  return ctx.model !== null && ctx.model.isArchitecture;
}

function architectures(ctx: Context): Architecture[] {
  return arch(ctx) ? ctx.doc.architectures : [];
}

function* nodes(ctx: Context): Generator<ArchNode> {
  for (const root of architectures(ctx)) {
    yield* iterArchNodes(root);
  }
}

/** The [container, is a level] pairs: the roots and their levels. */
function* containers(ctx: Context): Generator<[Architecture | Level, boolean]> {
  for (const root of architectures(ctx)) {
    yield [root, false];
    for (const child of root.children) {
      if (child instanceof Level) {
        yield [child, true];
      }
    }
  }
}

/** An element proper: not a level. */
function isElement(node: ArchNode | undefined): node is Element {
  return node instanceof Element && !(node instanceof Level);
}

function elements(ctx: Context): Element[] {
  return [...nodes(ctx)].filter(isElement);
}

function isFormalComment(node: ArchNode): node is Comment {
  return node instanceof Comment && (node.kind ?? '').trim() === FORMAL;
}

// L3: the values ------------------------------------------------------------

rule(
  'arch-element-name',
  'CGML-ARCH-4.1-1',
  3,
  ERROR,
  'an element has dName, a formal name',
  (ctx) => {
    for (const element of elements(ctx)) {
      if (element.name === null || !FORMAL_NAME_RE.test(element.name)) {
        ctx.emit(
          'arch-element-name',
          `element ${repr(element.id)}: dName ${repr(element.name)} is not a formal name`,
          element.elem,
        );
      }
    }
  },
);

rule(
  'arch-element-type',
  'CGML-ARCH-4.1-2',
  3,
  ERROR,
  'an element body starts with type/ <type>',
  (ctx) => {
    for (const element of elements(ctx)) {
      const first = element.records.length ? element.records[0] : null;
      if (element.data === null) {
        ctx.emit('arch-element-type', `element ${repr(element.id)} has no body`, element.elem);
      } else if (first === null || first.name !== TYPE_RECORD) {
        ctx.emit(
          'arch-element-type',
          `element ${repr(element.id)}: the first record is not type/`,
          element.elem,
        );
      } else if (!first.value.trim() || /\s/.test(first.value.trim())) {
        ctx.emit(
          'arch-element-type',
          `element ${repr(element.id)}: type ${repr(first.value)} is empty or has spaces`,
          element.elem,
        );
      }
    }
  },
);

function recordNameOk(name: string): boolean {
  const parts = name.split('.');
  return parts.length <= 2 && parts.every((part) => FORMAL_NAME_RE.test(part));
}

rule(
  'arch-record-names',
  'CGML-ARCH-4.1-3',
  3,
  ERROR,
  'the record names of an element are formal, unique, not reserved',
  (ctx) => {
    for (const element of elements(ctx)) {
      for (const [line, message] of element.recordErrors) {
        ctx.emit(
          'arch-record-names',
          `element ${repr(element.id)}: ${message} (line ${line + 1})`,
          element.elem,
        );
      }
      const seen = new Set<string>();
      for (const rec of element.records) {
        if (!recordNameOk(rec.name)) {
          ctx.emit(
            'arch-record-names',
            `element ${repr(element.id)}: record name ${repr(rec.name)}`,
            element.elem,
          );
        } else if (NOT_ELEMENT_RECORDS.includes(rec.name)) {
          ctx.emit(
            'arch-record-names',
            `element ${repr(element.id)}: ${rec.name}/ is not an element record`,
            element.elem,
          );
        } else if (seen.has(rec.name)) {
          ctx.emit(
            'arch-record-names',
            `element ${repr(element.id)}: record ${repr(rec.name)} is repeated`,
            element.elem,
          );
        }
        seen.add(rec.name);
      }
    }
  },
);

rule('arch-vertex-kind', 'CGML-ARCH-5-1', 3, ERROR, 'dVertex is port or junction', (ctx) => {
  for (const node of nodes(ctx)) {
    if (node instanceof Vertex && !(node instanceof Port || node instanceof Junction)) {
      ctx.emit(
        'arch-vertex-kind',
        `dVertex value ${repr(node.kind)} is not admissible in an architecture`,
        node.elem,
      );
    }
  }
});

rule(
  'arch-junction-geometry',
  'CGML-ARCH-5.2-1',
  3,
  ERROR,
  'the geometry of a junction is a point',
  (ctx) => {
    for (const node of nodes(ctx)) {
      if (node instanceof Junction && node.geometry !== null && !(node.geometry instanceof Point)) {
        ctx.emit(
          'arch-junction-geometry',
          `junction ${repr(node.id)} has a rect geometry`,
          node.elem,
        );
      }
    }
  },
);

rule(
  'arch-connection-data',
  'CGML-ARCH-6-2',
  3,
  ERROR,
  'the dData of a connection is the single record label/',
  (ctx) => {
    for (const root of architectures(ctx)) {
      for (const conn of root.connections) {
        if (conn.data === null) {
          continue;
        }
        const names = conn.records.map((r) => r.name);
        if (conn.recordErrors.length || names.length !== 1 || names[0] !== LABEL_RECORD) {
          ctx.emit(
            'arch-connection-data',
            `connection ${repr(conn.id)}: dData is not a single label/`,
            conn.elem,
          );
        }
      }
    }
  },
);

rule('arch-run', 'CGML-ARCH-8-1', 3, ERROR, 'an element has at most one non-empty run/', (ctx) => {
  for (const element of elements(ctx)) {
    const runs = element.records.filter((r) => r.name === RUN_RECORD).map((r) => r.value);
    if (runs.length > 1 || runs.some((value) => !value.trim())) {
      ctx.emit('arch-run', `element ${repr(element.id)}: run/ is repeated or empty`, element.elem);
    }
  }
});

rule(
  'arch-reference',
  'CGML-ARCH-10-1',
  3,
  ERROR,
  'the architecture/ of an element is a non-empty path',
  (ctx) => {
    for (const element of elements(ctx)) {
      for (const rec of element.records) {
        if (rec.name === REFERENCE_RECORD && !rec.value.trim()) {
          ctx.emit(
            'arch-reference',
            `element ${repr(element.id)}: architecture/ is empty`,
            element.elem,
          );
        }
      }
    }
  },
);

rule(
  'arch-level-time',
  'CGML-ARCH-9-2',
  3,
  ERROR,
  'the time/ of a level is a number and a time unit',
  (ctx) => {
    for (const node of nodes(ctx)) {
      if (!(node instanceof Level)) {
        continue;
      }
      for (const rec of node.records) {
        if (rec.name === TIME_RECORD && !TIME_RE.test(rec.value.trim())) {
          ctx.emit(
            'arch-level-time',
            `level ${repr(node.id)}: time/ ${repr(rec.value)} is not a time`,
            node.elem,
          );
        }
      }
    }
  },
);

rule(
  'arch-meta-params',
  'CGML-ARCH-3.3-2',
  3,
  WARNING,
  'the state machine metadata parameters are absent',
  (ctx) => {
    if (!arch(ctx) || ctx.doc.metaComment === null) {
      return;
    }
    for (const par of ctx.doc.metaParams) {
      if (STATE_MACHINE_PARAMS.includes(par.name)) {
        ctx.emit(
          'arch-meta-params',
          `${par.name}/ is a state machine parameter`,
          ctx.doc.metaComment.elem,
        );
      }
    }
  },
);

rule(
  'arch-formal-comments',
  'CGML-ARCH-11-2',
  3,
  WARNING,
  'CGML_META is the only formal comment',
  (ctx) => {
    for (const node of nodes(ctx)) {
      if (isFormalComment(node) && node.name !== META_NAME) {
        ctx.emit(
          'arch-formal-comments',
          `formal comment ${repr(node.id)} (${pyStr(node.name)}) in an architecture`,
          node.elem,
        );
      }
    }
  },
);

// L4: the structure ---------------------------------------------------------

rule('arch-single-root', 'CGML-ARCH-3.2-1', 4, ERROR, 'one root graph without a name', (ctx) => {
  const archs = architectures(ctx);
  if (!arch(ctx)) {
    return;
  }
  if (archs.length !== 1) {
    ctx.emit(
      'arch-single-root',
      `${archs.length} top-level graphs, expected one`,
      archs.length > 1 ? archs[1].elem : ctx.doc.root,
    );
  }
  for (const root of archs) {
    if (root.name !== null) {
      ctx.emit('arch-single-root', 'the root graph has a dName', root.elem);
    }
  }
});

rule(
  'arch-meta',
  'CGML-ARCH-3.3-1',
  4,
  ERROR,
  'the root holds one unlinked CGML_META with name/, and platform/ when an element has run/',
  (ctx) => {
    const archs = architectures(ctx);
    if (!archs.length) {
      return;
    }
    const doc = ctx.doc;
    const metas = [...nodes(ctx)].filter((n) => isFormalComment(n) && n.name === META_NAME);
    if (doc.metaComment === null) {
      ctx.emit('arch-meta', 'no CGML_META in the root', archs[0].elem);
      return;
    }
    for (const extra of metas.slice(1)) {
      ctx.emit('arch-meta', `a second CGML_META ${repr(extra.id)}`, extra.elem);
    }
    const required = ['name'];
    if (elements(ctx).some((e) => e.records.some((r) => r.name === RUN_RECORD))) {
      required.push('platform');
    }
    for (const name of required) {
      if (doc.param(name) === null) {
        ctx.emit('arch-meta', `CGML_META has no ${name}/`, doc.metaComment.elem);
      }
    }
    const ids = new Set(metas.map((m) => m.id));
    for (const root of archs) {
      for (const link of root.links) {
        if (ids.has(link.source) || ids.has(link.target)) {
          ctx.emit('arch-meta', `comment link ${repr(link.id)} on CGML_META`, link.elem);
        }
      }
    }
  },
);

rule(
  'arch-element-unique',
  'CGML-ARCH-4.1-1',
  4,
  ERROR,
  'the element names are unique in the document',
  (ctx) => {
    const seen = new Map<string, string | null>();
    for (const element of elements(ctx)) {
      if (element.name === null) {
        continue;
      }
      if (seen.has(element.name)) {
        ctx.emit(
          'arch-element-unique',
          `elements ${repr(seen.get(element.name))} and ${repr(element.id)} share the name ` +
            repr(element.name),
          element.elem,
        );
      } else {
        seen.set(element.name, element.id);
      }
    }
  },
);

rule(
  'arch-ports',
  'CGML-ARCH-5.1-1',
  4,
  ERROR,
  'ports live in the nested graph of an element, which holds ports only',
  (ctx) => {
    for (const [container] of containers(ctx)) {
      for (const child of container.children) {
        if (child instanceof Port) {
          ctx.emit('arch-ports', `port ${repr(child.id)} outside an element`, child.elem);
        } else if (isElement(child)) {
          for (const port of child.ports) {
            if (!(port instanceof Port)) {
              ctx.emit(
                'arch-ports',
                `node ${repr(port.id)} in the nested graph of element ${repr(child.id)} ` +
                  'is not a port',
                port.elem,
              );
            } else if (port.name === null) {
              ctx.emit('arch-ports', `port ${repr(port.id)} has no dName`, port.elem);
            }
          }
        }
      }
    }
  },
);

rule(
  'arch-port-names',
  'CGML-ARCH-5.1-2',
  4,
  ERROR,
  'the port names of an element are unique',
  (ctx) => {
    for (const element of elements(ctx)) {
      const seen = new Set<string>();
      for (const port of element.ports) {
        if (!(port instanceof Port) || port.name === null) {
          continue;
        }
        if (seen.has(port.name)) {
          ctx.emit(
            'arch-port-names',
            `element ${repr(element.id)}: port name ${repr(port.name)} is repeated`,
            port.elem,
          );
        }
        seen.add(port.name);
      }
    }
  },
);

rule(
  'arch-connection-ends',
  'CGML-ARCH-6-1',
  4,
  ERROR,
  'the ends of a connection are ports or junctions',
  (ctx) => {
    const ends = new Map<string | null, ArchNode>();
    for (const node of nodes(ctx)) {
      ends.set(node.id, node);
    }
    for (const root of architectures(ctx)) {
      for (const conn of root.connections) {
        for (const end of [conn.source, conn.target]) {
          const node = ends.get(end);
          if (!(node instanceof Port || node instanceof Junction)) {
            ctx.emit(
              'arch-connection-ends',
              `connection ${repr(conn.id)}: ${repr(end)} is not a port or a junction`,
              conn.elem,
            );
          }
        }
      }
    }
  },
);

rule(
  'arch-levels',
  'CGML-ARCH-9-1',
  4,
  ERROR,
  'a level is a named node of the root holding no level',
  (ctx) => {
    for (const [container, inLevel] of containers(ctx)) {
      for (const child of container.children) {
        if (!(child instanceof Level)) {
          continue;
        }
        if (inLevel) {
          ctx.emit(
            'arch-levels',
            `level ${repr(child.id)} inside level ${repr(container.id)}`,
            child.elem,
          );
        }
        if (child.name === null) {
          ctx.emit('arch-levels', `level ${repr(child.id)} has no dName`, child.elem);
        }
      }
    }
  },
);

rule(
  'arch-mark',
  'CGML-ARCH-9-4',
  4,
  ERROR,
  'the level/ of CGML_META excludes the level nodes, its time/ is a time',
  (ctx) => {
    if (!arch(ctx) || ctx.doc.metaComment === null) {
      return;
    }
    const elem = ctx.doc.metaComment.elem;
    const kind = ctx.doc.param(LEVEL_RECORD);
    const time = ctx.doc.param(TIME_RECORD);
    if (kind !== null && !kind.trim()) {
      ctx.emit('arch-mark', 'CGML_META: level/ is empty', elem);
    }
    if (time !== null && !TIME_RE.test(time.trim())) {
      ctx.emit('arch-mark', `CGML_META: time/ ${repr(time)} is not a time`, elem);
    }
    if (kind !== null && [...nodes(ctx)].some((n) => n instanceof Level)) {
      ctx.emit('arch-mark', 'level/ in CGML_META beside a level node', elem);
    }
  },
);

rule(
  'arch-comment-subjects',
  'CGML-ARCH-11-1',
  4,
  ERROR,
  'a comment link joins a comment and an element, a port, a junction, a connection or a level',
  (ctx) => {
    const table = new Map<string | null, ArchNode>();
    for (const node of nodes(ctx)) {
      table.set(node.id, node);
    }
    for (const root of architectures(ctx)) {
      const edges = new Map<string | null, Connection>(root.connections.map((c) => [c.id, c]));
      for (const link of root.links) {
        if (!(table.get(link.source) instanceof Comment)) {
          ctx.emit(
            'arch-comment-subjects',
            `comment link ${repr(link.id)}: source ${repr(link.source)} is not a comment`,
            link.elem,
          );
        }
        const subject = table.has(link.target) ? table.get(link.target) : edges.get(link.target);
        if (
          !(
            subject instanceof Element ||
            subject instanceof Port ||
            subject instanceof Junction ||
            subject instanceof Connection
          )
        ) {
          ctx.emit(
            'arch-comment-subjects',
            `comment link ${repr(link.id)}: ${repr(link.target)} is not a subject`,
            link.elem,
          );
        }
      }
    }
  },
);

rule(
  'arch-edge-order',
  'CGML-ARCH-3.2-3',
  4,
  WARNING,
  'the edges follow the nodes of the root',
  (ctx) => {
    for (const root of architectures(ctx)) {
      let seenEdge = false;
      for (const child of root.elem!.children) {
        if (child.tag === 'edge') {
          seenEdge = true;
        } else if (child.tag === 'node' && seenEdge) {
          ctx.emit(
            'arch-edge-order',
            `node ${repr(child.get('id'))} follows an edge of the root`,
            child,
          );
        }
      }
    }
  },
);

function onBorder(point: Point, rect: Rect): boolean {
  const near = (a: number, b: number): boolean => Math.abs(a - b) <= BORDER_TOLERANCE;
  const within = (a: number, size: number): boolean =>
    -BORDER_TOLERANCE <= a && a <= size + BORDER_TOLERANCE;
  return (
    ((near(point.x, 0) || near(point.x, rect.width)) && within(point.y, rect.height)) ||
    ((near(point.y, 0) || near(point.y, rect.height)) && within(point.x, rect.width))
  );
}

rule(
  'arch-port-border',
  'CGML-ARCH-5.1-3',
  4,
  WARNING,
  'a port point lies on the border of its element',
  (ctx) => {
    for (const element of elements(ctx)) {
      for (const port of element.ports) {
        if (!(port instanceof Port) || port.geometry === null) {
          continue;
        }
        if (!(port.geometry instanceof Point)) {
          ctx.emit(
            'arch-port-border',
            `port ${repr(port.id)}: the geometry is not a point`,
            port.elem,
          );
        } else if (element.geometry instanceof Rect && !onBorder(port.geometry, element.geometry)) {
          ctx.emit(
            'arch-port-border',
            `port ${repr(port.id)} lies off the border of ${repr(element.id)}`,
            port.elem,
          );
        }
      }
    }
  },
);
