import test from 'node:test';
import assert from 'node:assert/strict';

import { createTbcBisService } from '../src/integrations/tbc/bis.mjs';
import { createTbcClient } from '../src/integrations/tbc/client.mjs';
import { DEMO_ACCOUNTS, createDemoStore } from '../src/integrations/tbc/demo-fixtures.mjs';
import { createTbcTools } from '../src/agent/tools.mjs';

function makeDemoTools() {
  const bis = createTbcBisService({
    client: createTbcClient({ mode: 'demo' }),
    demoStore: createDemoStore(),
  });
  return createTbcTools(bis);
}

test('createTbcTools exposes all 17 BIS + FX + Solana tools with accurate requiresApproval flags', () => {
  const registry = makeDemoTools();
  assert.equal(registry.getMode(), 'demo');
  assert.equal(registry.tools.length, 17);

  const schemas = registry.getToolSchemas();
  const byName = new Map(schemas.map((t) => [t.name, t]));

  const readOnlyTools = [
    'get_account_balance',
    'get_account_statements',
    'get_account_movements',
    'get_movement_details',
    'get_single_transfer_status',
    'get_batch_transfer_status',
    'get_single_transfer_by_external_id',
    'get_batch_transfer_by_external_id',
    'get_commercial_exchange_rates',
    'get_official_exchange_rates',
    'convert_currency',
    'get_consolidated_gel_position',
    'get_solana_treasury_balance',
    'verify_solana_transaction',
  ];

  const mutatingTools = [
    'import_single_transfers',
    'import_batch_transfer',
    'execute_solana_devnet_payout',
  ];

  for (const name of readOnlyTools) {
    const tool = byName.get(name);
    assert.ok(tool, `Expected tool ${name} to exist`);
    assert.equal(tool.requiresApproval, false, `${name} must have requiresApproval: false`);
    assert.equal(tool.parameters.type, 'object');
  }

  for (const name of mutatingTools) {
    const tool = byName.get(name);
    assert.ok(tool, `Expected tool ${name} to exist`);
    assert.equal(tool.requiresApproval, true, `${name} must have requiresApproval: true`);
    assert.equal(tool.parameters.type, 'object');
  }
});

test('executeTool runs read and transfer tools end-to-end in demo mode', async () => {
  const registry = makeDemoTools();

  const balance = await registry.executeTool('get_account_balance', {
    iban: DEMO_ACCOUNTS.PRIMARY,
    currency: 'USD',
  });
  assert.equal(balance.mode, 'demo');
  assert.equal(balance.data.availableBalance, 140000);

  const transfer = await registry.executeTool('import_single_transfers', {
    singleTransferOrders: [
      {
        transferExternalId: 'tool-trf-1',
        transferType: 'TransferToOwnAccount',
        debitAccount: DEMO_ACCOUNTS.TRANSFER_A,
        creditAccount: DEMO_ACCOUNTS.TRANSFER_B,
        amount: 300,
        currency: 'EUR',
        description: 'Internal EUR rebalance',
      },
    ],
  });
  assert.equal(transfer.data.succeeded.length, 1);

  const lookup = await registry.executeTool('get_single_transfer_by_external_id', {
    transferExternalId: 'tool-trf-1',
  });
  assert.equal(lookup.data.currency, 'EUR');
  assert.equal(lookup.data.amount, 300);

  await assert.rejects(() => registry.executeTool('nonexistent_tool', {}), /Unknown TBC tool/);
});
