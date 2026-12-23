import { ProductionOrder, ModelCatalogueItem } from './types';

export const INITIAL_DEFAULT_CATALOGUE: ModelCatalogueItem[] = [
  {
    id: 'model-hafsah',
    name: 'Hafsah',
    targetQty: 500,
    price: 185000,
    colors: ['Hitam', 'Navy', 'Maroon'],
    standardCuttingLeadDays: 3,
    standardSewingLeadDays: 2,
    tags: ['Bordir'],
    bom: [
      {
        id: 'bom-h-1',
        category: 'Fabric',
        name: 'Kain Rayon Twill Premium 30s',
        spec: 'Lebar 150cm, Gramasi 180gsm',
        consumption: 2.85,
        unit: 'meter',
        unitCost: 32000,
        supplier: 'Mitra Tekstil Sejahtera'
      },
      {
        id: 'bom-h-2',
        category: 'Lining',
        name: 'Furing Asahi Halus',
        spec: 'Lebar 115cm, breathable',
        consumption: 1.80,
        unit: 'meter',
        unitCost: 11000,
        supplier: 'Mitra Tekstil Sejahtera'
      },
      {
        id: 'bom-h-3',
        category: 'Trims & Fasteners',
        name: 'Resleting Jepang YKK 50cm',
        spec: 'Invisible zipper color matched',
        consumption: 1,
        unit: 'pcs',
        unitCost: 6500,
        supplier: 'YKK Fastening'
      },
      {
        id: 'bom-h-4',
        category: 'Trims & Fasteners',
        name: 'Kancing Jamur Bungkus 18L',
        spec: 'Matching fabric cover',
        consumption: 4,
        unit: 'pcs',
        unitCost: 800,
        supplier: 'Aneka Kancing'
      },
      {
        id: 'bom-h-5',
        category: 'Embellishments',
        name: 'Benang Bordir Rayon Filamen',
        spec: 'Motif dada & manset',
        consumption: 1,
        unit: 'set',
        unitCost: 12500,
        supplier: 'Bordirindo'
      },
      {
        id: 'bom-h-6',
        category: 'Labels & Packaging',
        name: 'Woven Label & Polybag',
        spec: 'Branded standard pack',
        consumption: 1,
        unit: 'set',
        unitCost: 2450,
        supplier: 'Packindo Jaya'
      }
    ],
    createdAt: '2026-01-01T00:00:00.000Z'
  },
  {
    id: 'model-cordelia',
    name: 'Cordelia',
    targetQty: 800,
    price: 240000,
    colors: ['Sage Green', 'Dusty Pink'],
    standardCuttingLeadDays: 3,
    standardSewingLeadDays: 2,
    tags: ['Payet'],
    bom: [
      {
        id: 'bom-c-1',
        category: 'Fabric',
        name: 'Kain Ceruty Babydoll Armani',
        spec: 'Double layer drape',
        consumption: 3.20,
        unit: 'meter',
        unitCost: 35000,
        supplier: 'Bandung Tekstil'
      },
      {
        id: 'bom-c-2',
        category: 'Lining',
        name: 'Furing Roberto Cavalli Silk',
        spec: 'Soft touch lining',
        consumption: 2.00,
        unit: 'meter',
        unitCost: 22000,
        supplier: 'Bandung Tekstil'
      },
      {
        id: 'bom-c-3',
        category: 'Embellishments',
        name: 'Payet Jepang MGB & Mutiara Swarovski',
        spec: 'Handmade beading kit',
        consumption: 1,
        unit: 'set',
        unitCost: 28000,
        supplier: 'Aneka Payet'
      },
      {
        id: 'bom-c-4',
        category: 'Trims & Fasteners',
        name: 'Resleting Belakang YKK 55cm',
        spec: 'Invisible color matched',
        consumption: 1,
        unit: 'pcs',
        unitCost: 7000,
        supplier: 'YKK Fastening'
      },
      {
        id: 'bom-c-5',
        category: 'Labels & Packaging',
        name: 'Exclusive Box & Dustbag Poly',
        spec: 'Premium presentation',
        consumption: 1,
        unit: 'set',
        unitCost: 4500,
        supplier: 'Packindo Jaya'
      }
    ],
    createdAt: '2026-01-01T00:00:00.000Z'
  },
  {
    id: 'model-xena',
    name: 'Xena',
    targetQty: 650,
    price: 195000,
    colors: ['Mocca', 'Black'],
    standardCuttingLeadDays: 3,
    standardSewingLeadDays: 2,
    tags: ['50%'],
    createdAt: '2026-01-01T00:00:00.000Z'
  },
  {
    id: 'model-slim-denim',
    name: 'SLIM-DENIM-DB',
    targetQty: 1200,
    price: 275000,
    colors: ['Dark Blue', 'Indigo', 'Black'],
    standardCuttingLeadDays: 3,
    standardSewingLeadDays: 2,
    tags: ['Bordir'],
    createdAt: '2026-01-01T00:00:00.000Z'
  },
  {
    id: 'model-crew-tee',
    name: 'CREW-TEE-WT',
    targetQty: 3500,
    price: 85000,
    colors: ['White', 'Natural', 'Navy'],
    standardCuttingLeadDays: 3,
    standardSewingLeadDays: 2,
    tags: ['50%'],
    createdAt: '2026-01-01T00:00:00.000Z'
  },
  {
    id: 'model-overs-hd',
    name: 'OVERS-HD-GY',
    targetQty: 800,
    price: 320000,
    colors: ['Heather Gray', 'Charcoal', 'Oatmeal'],
    standardCuttingLeadDays: 3,
    standardSewingLeadDays: 2,
    tags: ['Payet'],
    createdAt: '2026-01-01T00:00:00.000Z'
  },
];

export const INITIAL_ORDERS: ProductionOrder[] = [
  {
    id: 'PO-201',
    orderNumber: 'PO-201',
    styleCode: 'SLIM-DENIM-DB',
    color: 'Dark Blue, Indigo',
    customer: 'Levi Strauss & Co.',
    quantity: 1200,
    completedQty: 0,
    status: 'Cutting',
    priority: 'High',
    tags: ['Bordir'],
    startDate: '2026-06-12',
    dueDate: '2026-06-20',
    notes: 'Premium dark blue denim. Ensure pattern alignment before cutting. Stretch material.',
    line: 'Line 1',
    history: []
  },
  {
    id: 'PO-202',
    orderNumber: 'PO-202',
    styleCode: 'CREW-TEE-WT',
    color: 'White, Natural',
    customer: 'Uniqlo USA',
    quantity: 3500,
    completedQty: 1200,
    status: 'Cutting',
    priority: 'Medium',
    tags: ['50%'],
    startDate: '2026-06-14',
    dueDate: '2026-06-25',
    notes: '100% Organic white cotton crewnecks. High volume run.',
    line: 'Line 2',
    history: []
  },
  {
    id: 'PO-203',
    orderNumber: 'PO-203',
    styleCode: 'OVERS-HD-GY',
    color: 'Heather Gray, Charcoal',
    customer: 'Zara Retail',
    quantity: 800,
    completedQty: 450,
    status: 'Sewing',
    priority: 'High',
    tags: ['Payet'],
    startDate: '2026-06-10',
    dueDate: '2026-06-18',
    notes: 'Heavyweight gray fleece hoodies. Check double-stitch hem quality.',
    line: 'Line 1',
    history: [
      {
        timestamp: '2026-06-12T14:15:00.000Z',
        fromStatus: 'Cutting',
        toStatus: 'Sewing',
        notes: 'Cutting completed 100%. Transferred to sewing lines.'
      }
    ]
  },
  {
    id: 'PO-204',
    orderNumber: 'PO-204',
    styleCode: 'LINEN-SH-BE',
    customer: 'H&M Logistics',
    quantity: 1500,
    completedQty: 1500,
    status: 'Finish Good',
    priority: 'Low',
    tags: ['50%'],
    startDate: '2026-06-05',
    dueDate: '2026-06-15',
    notes: 'Beige linen shirts, short sleeve. Eco-friendly coconut buttons.',
    line: 'Line 3',
    history: [
      {
        timestamp: '2026-06-08T11:00:00.000Z',
        fromStatus: 'Cutting',
        toStatus: 'Sewing',
        notes: 'Moved to Line 3 sewing.'
      },
      {
        timestamp: '2026-06-14T16:30:00.000Z',
        fromStatus: 'Sewing',
        toStatus: 'Finish Good',
        notes: 'Sewing done. Ironed, tagged, and packed in polybags.'
      }
    ]
  },
  {
    id: 'PO-205',
    orderNumber: 'PO-205',
    styleCode: 'CHINO-PT-KH',
    customer: 'Banana Republic',
    quantity: 1000,
    completedQty: 200,
    status: 'Sewing',
    priority: 'Medium',
    tags: ['Bordir', 'Payet'],
    startDate: '2026-06-08',
    dueDate: '2026-06-22',
    notes: 'Khaki smart chino pants. Zipper assemblies in batch B.',
    line: 'Line 2',
    history: [
      {
        timestamp: '2026-06-10T17:00:00.000Z',
        fromStatus: 'Cutting',
        toStatus: 'Sewing',
        notes: 'Cutting phase ready. Begun sewing cuffs.'
      }
    ]
  },
  {
    id: 'PO-206',
    orderNumber: 'PO-206',
    styleCode: 'ATHL-LEG-BLK',
    customer: 'Under Armour',
    quantity: 2000,
    completedQty: 0,
    status: 'Cutting',
    priority: 'High',
    tags: ['Bordir'],
    startDate: '2026-06-15',
    dueDate: '2026-06-28',
    notes: 'Black nylon-spandex active athletic leggings. High elasticity yarn.',
    line: 'Line 1',
    history: []
  }
];

export const MOCK_EXCEL_CSV_STRING = `Order Number,Style Code,Customer,Quantity,Completed Qty,Status,Priority,Start Date,Due Date,Notes
PO-208,WIND-JKT-NY,Patagonia,1400,200,Sewing,Medium,2026-06-11,2026-06-24,Nylon windbreaker midnight navy. Recycled materials.
PO-209,SPRT-BRA-PK,Lululemon,2200,2200,Finish Good,Medium,2026-06-04,2026-06-16,Pink high-support sports bras.
PO-210,CORD-JKT-BR,Carhartt WIP,450,0,Cutting,Low,2026-06-16,2026-07-02,Brown corduroy jackets. Heavy brass rivets.`;
