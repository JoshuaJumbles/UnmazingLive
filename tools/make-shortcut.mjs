#!/usr/bin/env node
// Builds the "Send to Unmazing" shortcut: a share-sheet action that uploads an
// SVG to the admin API as a draft maze. Shortcuts only imports signed files,
// so this needs macOS (`plutil`, `shortcuts sign`) and an iCloud sign-in.
//
//   node tools/make-shortcut.mjs [--api https://api.unmazing.live]
//                                [--admin https://admin.unmazing.live]
//                                [--name "Send to Unmazing"]
//
// The admin token is not in the file. Shortcuts asks for it when the shortcut
// is added, and keeps it in the shortcut on that device.

import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const option = (flag, fallback) => {
  const at = args.indexOf(flag);
  return at >= 0 && args[at + 1] ? args[at + 1] : fallback;
};
const api = option('--api', 'https://api.unmazing.live').replace(/\/$/, '');
const admin = option('--admin', 'https://admin.unmazing.live');
const name = option('--name', 'Send to Unmazing');
// For testing against a local worker: bakes its token in and skips the
// question. Refused for any other address, since the file then carries it.
const bakedToken = process.env.UNMAZING_TEST_TOKEN ?? '';
if (bakedToken && new URL(api).hostname !== 'localhost') {
  console.error('UNMAZING_TEST_TOKEN is only for --api http://localhost:…');
  process.exit(1);
}

// --- Shortcuts' serialised values ---------------------------------------

const SLOT = '￼';
const uuid = () => randomUUID().toUpperCase();

/** Text with variables: strings as they are, variables where they fall. */
const text = (...parts) => {
  let string = '';
  const attachmentsByRange = {};
  for (const part of parts) {
    if (typeof part === 'string') string += part;
    else {
      attachmentsByRange[`{${string.length}, 1}`] = part;
      string += SLOT;
    }
  }
  return { Value: { string, attachmentsByRange }, WFSerializationType: 'WFTextTokenString' };
};
const attachment = (variable) => ({ Value: variable, WFSerializationType: 'WFTextTokenAttachment' });
const outputOf = (id, outputName) => ({ Type: 'ActionOutput', OutputUUID: id, OutputName: outputName });
const sharedFile = { Type: 'ExtensionInput' };
const sharedFileName = {
  Type: 'ExtensionInput',
  Aggrandizements: [{ Type: 'WFPropertyVariableAggrandizement', PropertyName: 'Name' }],
};
const action = (identifier, parameters) => ({
  WFWorkflowActionIdentifier: `is.workflow.actions.${identifier}`,
  WFWorkflowActionParameters: parameters,
});

// --- The shortcut ---------------------------------------------------------

const token = uuid();
const encodedName = uuid();
const response = uuid();
const error = uuid();
const title = uuid();
const branch = uuid();

const actions = [
  // 0: the admin token, filled in by the import question below.
  action('gettext', { UUID: token, WFTextActionText: bakedToken }),
  action('urlencode', { UUID: encodedName, WFEncodeMode: 'Encode', WFInput: text(sharedFileName) }),
  action('downloadurl', {
    UUID: response,
    WFURL: text(`${api}/admin/mazes?name=`, outputOf(encodedName, 'URL Encoded Text')),
    WFHTTPMethod: 'POST',
    ShowHeaders: true,
    WFHTTPHeaders: {
      Value: {
        WFDictionaryFieldValueItems: [
          { WFItemType: 0, WFKey: text('Authorization'), WFValue: text('Bearer ', outputOf(token, 'Text')) },
        ],
      },
      WFSerializationType: 'WFDictionaryFieldValue',
    },
    WFHTTPBodyType: 'File',
    WFRequestVariable: attachment(sharedFile),
  }),
  // The service answers { error } when it refuses and { maze } when it accepts.
  action('getvalueforkey', {
    UUID: error,
    WFGetDictionaryValueType: 'Value',
    WFDictionaryKey: 'error',
    WFInput: attachment(outputOf(response, 'Contents of URL')),
  }),
  action('conditional', {
    GroupingIdentifier: branch,
    WFControlFlowMode: 0,
    WFCondition: 100, // has any value
    WFInput: { Type: 'Variable', Variable: attachment(outputOf(error, 'Dictionary Value')) },
  }),
  action('alert', {
    WFAlertActionTitle: 'Not uploaded',
    WFAlertActionMessage: text(outputOf(error, 'Dictionary Value')),
    WFAlertActionCancelButtonShown: false,
  }),
  action('conditional', { GroupingIdentifier: branch, WFControlFlowMode: 1 }),
  action('getvalueforkey', {
    UUID: title,
    WFGetDictionaryValueType: 'Value',
    WFDictionaryKey: 'maze.title',
    WFInput: attachment(outputOf(response, 'Contents of URL')),
  }),
  action('alert', {
    WFAlertActionTitle: 'Sent to Unmazing Live',
    WFAlertActionMessage: text(
      outputOf(title, 'Dictionary Value'),
      ' is a draft. Open the admin tool to preview and publish it?',
    ),
    WFAlertActionCancelButtonShown: true,
  }),
  action('openurl', { WFInput: text(admin) }),
  action('conditional', { GroupingIdentifier: branch, WFControlFlowMode: 2 }),
];

const shortcut = {
  WFWorkflowClientVersion: '2302.0.4',
  WFWorkflowMinimumClientVersion: 900,
  WFWorkflowMinimumClientVersionString: '900',
  WFWorkflowIcon: { WFWorkflowIconStartColor: 4274264319, WFWorkflowIconGlyphNumber: 59771 },
  WFWorkflowTypes: ['ActionExtension'],
  WFQuickActionSurfaces: [],
  WFWorkflowHasShortcutInputVariables: true,
  WFWorkflowInputContentItemClasses: ['WFGenericFileContentItem'],
  WFWorkflowOutputContentItemClasses: [],
  WFWorkflowHasOutputFallback: false,
  // Run from the Shortcuts app instead of the share sheet: pick a file.
  WFWorkflowNoInputBehavior: {
    Name: 'WFWorkflowNoInputBehaviorAskForInput',
    Parameters: { ItemClass: 'WFGenericFileContentItem' },
  },
  WFWorkflowImportQuestions: bakedToken ? [] : [
    {
      ActionIndex: 0,
      Category: 'Parameter',
      ParameterKey: 'WFTextActionText',
      Text: 'Your Unmazing Live admin token',
      DefaultValue: '',
    },
  ],
  WFWorkflowActions: actions,
};

// --- Write and sign -------------------------------------------------------

const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'shortcut');
mkdirSync(out, { recursive: true });
const unsigned = join(out, `${name}.unsigned.shortcut`);
const signed = join(out, `${name}.shortcut`);

writeFileSync(unsigned, JSON.stringify(shortcut));
execFileSync('plutil', ['-convert', 'binary1', unsigned]);
try {
  execFileSync('shortcuts', ['sign', '--mode', 'anyone', '--input', unsigned, '--output', signed], {
    stdio: ['ignore', 'inherit', 'pipe'],
  });
} finally {
  rmSync(unsigned);
}
console.log(`Wrote ${signed}\nUploads to ${api}`);
