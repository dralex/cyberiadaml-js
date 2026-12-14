/* -----------------------------------------------------------------------------
 * The Cyberiada State Machine JavaScript Library
 *
 * The architecture documents of the core (EXT-ARCH)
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

import { minimal } from './docbuilder';

import * as core from '../../src/core';
import { Report } from '../../src/core/findings';
import { Context } from '../../src/core/rules';
import { load, XElement } from '../../src/core/xml';

const ARCH = `\
<?xml version="1.0" encoding="utf-8"?>
<graphml xmlns="http://graphml.graphdrawing.org/xmlns">
  <data key="gFormat">Cyberiada-GraphML-Architecture-1.0</data>
  <key id="dName" for="node" attr.name="name" attr.type="string"/>
  <key id="dData" for="node" attr.name="data" attr.type="string"/>
  <key id="dData" for="edge" attr.name="data" attr.type="string"/>
  <key id="dNote" for="node" attr.name="note" attr.type="string"/>
  <key id="dVertex" for="node" attr.name="vertex" attr.type="string"/>
  <key id="dPivot" for="edge" attr.name="pivot" attr.type="string"/>
  <graph id="G" edgedefault="directed">
    <node id="lScenario">
      <data key="dName">Scenario</data>
      <data key="dData">level/ scenario

time/ 10 ms</data>
      <graph id="lScenario:">
        <node id="ok">
          <data key="dName">ok</data>
          <data key="dData">type/ button

name/ Start</data>
          <graph id="ok:">
            <node id="ok:1">
              <data key="dVertex">port</data>
              <data key="dName">1</data>
            </node>
          </graph>
        </node>
      </graph>
    </node>
    <node id="j1">
      <data key="dVertex">junction</data>
    </node>
    <node id="note">
      <data key="dNote">informal</data>
      <data key="dData">the start button</data>
    </node>
    <node id="nMeta">
      <data key="dNote">formal</data>
      <data key="dName">CGML_META</data>
      <data key="dData">name/ Box

platform/ ArduinoUno</data>
    </node>
    <edge id="w1" source="ok:1" target="j1">
      <data key="dData">label/ wire</data>
    </edge>
    <edge id="note-ok" source="note" target="ok">
      <data key="dPivot"/>
    </edge>
  </graph>
</graphml>
`;

function tree(text: string): XElement {
  return load(text, new Context(new Report(), 'test.graphml'))!.root;
}

function failure(action: () => unknown): core.CGMLError {
  try {
    action();
  } catch (error) {
    if (error instanceof core.CGMLError) {
      return error;
    }
    throw error;
  }
  throw new Error('no CGMLError');
}

function records(params: core.Param[]): string[][] {
  return params.map((r) => [r.name, r.value]);
}

test('a program reading state machines never takes an architecture', () => {
  for (const strict of [true, false]) {
    const error = failure(() => core.read(ARCH, { strict }));
    expect(error.findings.at(-1)!.rule).toBe('arch-option');
    expect(error.findings.at(-1)!.req).toBe('CGML-ARCH-3.1-2');
    expect(error.message).toContain('architecture option');
  }
});

test('the model of an architecture read with the option', () => {
  const document = core.read(ARCH, { strict: true, architecture: true });
  expect(document.isArchitecture).toBe(true);
  expect(document.machines).toEqual([]);
  expect(document.label).toBe(core.FORMAT_ARCHITECTURE);
  expect(document.isFa).toBe(false);
  expect(document.param('platform')).toBe('ArduinoUno');
  const arch = document.architecture!;
  expect(arch.id).toBe('G');
  const level = arch.children[0] as core.Level;
  expect(level).toBeInstanceOf(core.Level);
  expect(level.record('time')).toBe('10 ms');
  const element = level.children[0] as core.Element;
  expect(element).toBeInstanceOf(core.Element);
  expect(element.record('type')).toBe('button');
  expect(records(element.records)).toEqual([
    ['type', 'button'],
    ['name', 'Start'],
  ]);
  expect(element.parent).toBe(level);
  expect(element.line).not.toBeNull();
  const port = element.ports[0];
  expect(port).toBeInstanceOf(core.Port);
  expect(port.name).toBe('1');
  expect(arch.children[1]).toBeInstanceOf(core.Junction);
  const connection = arch.connections[0];
  expect(connection).toBeInstanceOf(core.Connection);
  expect(records(connection.records)).toEqual([['label', 'wire']]);
  expect(arch.links[0].target).toBe('ok');
});

test('the option reads a state machine document as it is', () => {
  const text = minimal();
  const plain = core.read(text, { strict: true });
  const optioned = core.read(text, { strict: true, architecture: true });
  expect(optioned.isArchitecture).toBe(false);
  expect(optioned.machines.length).toBeGreaterThan(0);
  expect(core.dump(optioned)).toBe(core.dump(plain));
});

test('an architecture is written in its dialect and read back', () => {
  const document = core.read(ARCH, { strict: true, architecture: true });
  const text = core.write(document);
  const root = tree(text);
  expect(root.children.find((c) => c.tag === 'data')!.text).toBe(core.FORMAT_ARCHITECTURE);
  const graph = root.children.find((c) => c.tag === 'graph')!;
  const keys = [...graph.iter('data')].map((d) => d.get('key'));
  expect(keys).not.toContain('dStateMachine');
  expect(text).not.toContain('standardVersion');
  const nodes = graph.children.filter((c) => c.tag === 'node');
  expect(nodes[0].get('id')).toBe('nMeta');
  expect(graph.children.slice(-2).map((c) => c.tag)).toEqual(['edge', 'edge']);
  const again = core.read(text, { strict: true, architecture: true });
  expect(core.dump(again)).toBe(core.dump(document));
});

test('a model built in memory: the records and the nested graph', () => {
  const element = new core.Element('uno', null, {
    name: 'uno',
    records: [
      new core.Param('type', 'arduino-uno-r3', 0),
      new core.Param('run', 'main.graphml', 1),
    ],
    geometry: new core.Rect(0, 0, 100, 60),
    ports: [
      new core.Port('uno:D2', null, { name: 'D2', kind: 'port', geometry: new core.Point(50, 0) }),
    ],
  });
  const junction = new core.Junction('j1', null, {
    kind: 'junction',
    geometry: new core.Point(50, -40),
  });
  const connection = new core.Connection('w1', null, {
    source: 'uno:D2',
    target: 'j1',
    records: [new core.Param('label', 'wire', 0)],
  });
  const arch = new core.Architecture('G', null, {
    children: [element, junction],
    connections: [connection],
  });
  const document = new core.Document(null, {
    format: core.FORMAT_ARCHITECTURE,
    isArchitecture: true,
    architectures: [arch],
    metaParams: [new core.Param('name', 'Built', 0), new core.Param('platform', 'ArduinoUno', 1)],
  });
  const text = core.write(document);
  expect(text).toContain('<graph id="uno:">');
  expect(text).toContain('type/ arduino-uno-r3\n\nrun/ main.graphml');
  const again = core.read(text, { strict: true, architecture: true });
  expect(again.param('name')).toBe('Built');
  expect(again.architecture!.children[0].id).toBe('nMeta');
  const built = again.architecture!.children[1] as core.Element;
  expect(built.record('run')).toBe('main.graphml');
  expect(built.ports[0].geometry).toEqual(new core.Point(50, 0));
  expect(again.architecture!.connections[0].records[0].value).toBe('wire');
});

test('a draft: refused strictly, read permissively with findings', () => {
  const draft = ARCH.replace('type/ button', 'kind/ button');
  const error = failure(() => core.read(draft, { strict: true, architecture: true }));
  expect(error.findings.map((f) => f.req)).toContain('CGML-ARCH-4.1-2');
  const document = core.read(draft, { architecture: true });
  expect(document.findings.map((f) => f.req)).toContain('CGML-ARCH-4.1-2');
  failure(() => core.write(document));
});
