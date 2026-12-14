import test from 'node:test';
import assert from 'node:assert/strict';
import {privateSupportPilotEnabled} from '../src/lib/privateSupportPilot.ts';
test('production always uses legacy even with opt-in flag',()=>{for(const flag of [true,'true','1',undefined])assert.equal(privateSupportPilotEnabled(false,flag),false);});
test('development requires exact explicit opt-in',()=>{assert.equal(privateSupportPilotEnabled(true,'true'),true);for(const flag of [true,'TRUE','1','false','',undefined])assert.equal(privateSupportPilotEnabled(true,flag),false);});
