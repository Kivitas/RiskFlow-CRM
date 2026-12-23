import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { roundMoney } from '@/lib/money';

const PDF_CURRENCY_FALLBACKS = {
  '₹': 'INR ',
  '₪': 'ILS ',
  '₺': 'TRY ',
  '₫': 'VND ',
  '₩': 'KRW ',
  '₽': 'RUB ',
  '₴': 'UAH ',
  '฿': 'THB ',
  '₦': 'NGN ',
};

// Replaces currency symbols unsupported by jsPDF's built-in Helvetica font with ISO codes.
const safePdfText = (value) =>
  String(value ?? '').replace(/[₹₪₺₫₩₽₴฿₦]/g, (symbol) => PDF_CURRENCY_FALLBACKS[symbol] || symbol);

const formatDocumentDate = (dateValue) => {
  if (!dateValue) {
    return new Date().toISOString().slice(0, 10);
  }
  const raw = String(dateValue).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(raw)) {
    return raw.slice(0, 10);
  }
  const parsed = new Date(raw);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toISOString().slice(0, 10);
  }
  return raw;
};

const getPageHeight = (doc) => doc.internal?.pageSize?.getHeight?.() || 297;

const money = (value, currencyInfo) => {
  const amount = Number(value || 0);
  const locale = currencyInfo?.locale || 'en-US';
  const code = currencyInfo?.code || 'USD';
  const decimals = Number.isInteger(currencyInfo?.decimals) ? currencyInfo.decimals : ['JPY', 'KRW'].includes(code) ? 0 : 2;
  const formatted = new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: code,
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(amount);
  return safePdfText(formatted);
};

const sanitizeFilename = (value, fallback) =>
  String(value || fallback || 'document')
    // eslint-disable-next-line no-control-regex
    .replace(/[<>:"/\\|?*\u0000-\u001F]/g, '-')
    .replace(/\s+/g, '-')
    .toLowerCase();

const addBrandHeader = (doc, profile, title, documentNumber, documentDate) => {
  doc.setFillColor(10, 26, 62);
  doc.rect(0, 0, 210, 36, 'F');

  if (profile.logoDataUrl) {
    try {
      doc.addImage(profile.logoDataUrl, 'PNG', 14, 8, 18, 18);
    } catch {
      try {
        doc.addImage(profile.logoDataUrl, 'JPEG', 14, 8, 18, 18);
      } catch {
        // ignore unsupported image formats
      }
    }
  } else {
    doc.setFillColor(37, 99, 235);
    doc.roundedRect(14, 8, 18, 18, 4, 4, 'F');
    doc.setFontSize(15);
    doc.setFont(undefined, 'bold');
    doc.setTextColor(255, 255, 255);
    doc.text('R', 23, 20, { align: 'center' });
  }

  doc.setTextColor(255, 255, 255);
  doc.setFont(undefined, 'normal');
  doc.setFontSize(20);
  doc.text(safePdfText(profile.companyName || 'RiskFlow Workspace'), 38, 16);
  doc.setFontSize(10);
  doc.text(safePdfText(profile.companyEmail || 'workspace@local'), 38, 23);
  if (profile.companyPhone) {
    doc.text(safePdfText(profile.companyPhone), 38, 29);
  }

  doc.setFontSize(22);
  doc.text(safePdfText(title), 196, 15, { align: 'right' });
  doc.setFontSize(10);
  doc.text(`No: ${safePdfText(documentNumber)}`, 196, 22, { align: 'right' });
  doc.text(`Date: ${formatDocumentDate(documentDate)}`, 196, 28, { align: 'right' });

  return 48;
};

const addBusinessMeta = (doc, profile, startY, currencyInfo) => {
  const leftLines = [
    profile.companyAddress,
    profile.companyWebsite,
  ].filter(Boolean);

  const rightLines = [
    profile.gstNumber ? `GST: ${profile.gstNumber}` : '',
    profile.vatNumber ? `VAT: ${profile.vatNumber}` : '',
    profile.panNumber ? `Tax ID: ${profile.panNumber}` : '',
    profile.registrationNumber ? `Reg No: ${profile.registrationNumber}` : '',
    currencyInfo?.code ? `Currency: ${currencyInfo.code}` : '',
  ].filter(Boolean);

  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  leftLines.forEach((line, index) => {
    doc.text(safePdfText(line), 14, startY + index * 5);
  });
  rightLines.forEach((line, index) => {
    doc.text(safePdfText(line), 196, startY + index * 5, { align: 'right' });
  });

  return startY + Math.max(leftLines.length, rightLines.length, 1) * 5 + 6;
};

const addBillToSection = (doc, { label, name, lines }, x, y, width) => {
  doc.setDrawColor(226, 232, 240);
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(x, y, width, 26, 3, 3, 'FD');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text(safePdfText(label), x + 4, y + 6);
  doc.setFontSize(11);
  doc.setTextColor(30, 41, 59);
  doc.text(safePdfText(name || '-'), x + 4, y + 12);
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  lines.filter(Boolean).slice(0, 2).forEach((line, index) => {
    doc.text(safePdfText(line), x + 4, y + 18 + index * 4.5);
  });
};

const addTotals = (doc, rows, x, startY) => {
  let y = startY;
  rows.forEach((row) => {
    doc.setFontSize(row.emphasis ? 11 : 10);
    doc.setTextColor(row.emphasis ? 15 : 71, row.emphasis ? 23 : 85, row.emphasis ? 42 : 105);
    doc.text(safePdfText(row.label), x, y);
    doc.text(safePdfText(row.value), 196, y, { align: 'right' });
    y += row.emphasis ? 7 : 6;
  });
  return y;
};

const measureFooterReserve = (doc, profile) => {
  const baseReserve = 42;
  if (!profile.invoiceFooterNote) {
    return baseReserve;
  }
  const wrapped = doc.splitTextToSize(safePdfText(profile.invoiceFooterNote), 88);
  const lineCount = Array.isArray(wrapped) ? wrapped.length : 1;
  return baseReserve + Math.max(0, lineCount - 4) * 4.5;
};

const addFooter = (doc, profile) => {
  const pageHeight = getPageHeight(doc);
  doc.setFontSize(9);
  const wrapped = profile.invoiceFooterNote
    ? doc.splitTextToSize(safePdfText(profile.invoiceFooterNote), 88)
    : null;
  const noteLineCount = Array.isArray(wrapped) ? wrapped.length : wrapped ? 1 : 1;
  const lineHeight = 4.5;
  const extraLines = Math.max(0, noteLineCount - 4);
  const footerY = Math.max(20, pageHeight - 31 - extraLines * lineHeight);

  doc.setDrawColor(226, 232, 240);
  doc.line(14, footerY - 6, 196, footerY - 6);
  doc.setTextColor(71, 85, 105);

  const bankLines = [
    profile.bankName ? `Bank: ${profile.bankName}` : '',
    profile.bankAccountName ? `A/C Name: ${profile.bankAccountName}` : '',
    profile.bankAccountNumber ? `A/C No: ${profile.bankAccountNumber}` : '',
    profile.bankIfsc ? `IFSC/Routing: ${profile.bankIfsc}` : '',
    profile.bankSwift ? `SWIFT: ${profile.bankSwift}` : '',
  ].filter(Boolean);

  bankLines.slice(0, 3).forEach((line, index) => {
    doc.text(safePdfText(line), 14, footerY + index * lineHeight);
  });

  if (wrapped) {
    doc.text(wrapped, 108, footerY);
  } else {
    doc.text('Thank you for your business.', 108, footerY);
  }
};

const baseDoc = ({ profile, title, documentNumber, documentDate, currencyInfo }) => {
  const doc = new jsPDF();
  let y = addBrandHeader(doc, profile, title, documentNumber, documentDate);
  y = addBusinessMeta(doc, profile, y, currencyInfo);
  return { doc, y };
};

const buildInvoice = ({
  profile,
  title,
  documentNumber,
  documentDate,
  currencyInfo,
  partyLabel = 'Bill To',
  customerName,
  customerLines,
  metaLines,
  tableHead,
  items,
  totals,
  fileName,
}) => {
  const { doc, y } = baseDoc({ profile, title, documentNumber, documentDate, currencyInfo });

  addBillToSection(doc, {
    label: partyLabel,
    name: customerName,
    lines: customerLines,
  }, 14, y, 88);

  addBillToSection(doc, {
    label: 'Document Details',
    name: title,
    lines: metaLines,
  }, 108, y, 88);

  autoTable(doc, {
    startY: y + 34,
    head: [tableHead || ['Description', 'Qty', 'Unit Price', 'Amount']],
    body: items.map((item) => [
      safePdfText(item.description),
      safePdfText(item.quantity),
      safePdfText(item.unitPrice),
      safePdfText(item.amount),
    ]),
    styles: {
      fontSize: 9,
      cellPadding: 3,
      textColor: [51, 65, 85],
    },
    headStyles: {
      fillColor: [29, 78, 216],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    columnStyles: {
      1: { halign: 'right', cellWidth: 22 },
      2: { halign: 'right', cellWidth: 32 },
      3: { halign: 'right', cellWidth: 32 },
    },
    margin: { left: 14, right: 14 },
  });

  const pageHeight = getPageHeight(doc);
  const footerReserve = measureFooterReserve(doc, profile);
  const totalsHeight = totals.reduce((sum, row) => sum + (row.emphasis ? 7 : 6), 0) + 8;
  let tableY = (doc.lastAutoTable?.finalY || y + 90) + 10;
  if (tableY + totalsHeight > pageHeight - footerReserve) {
    doc.addPage();
    tableY = 20;
  }

  addTotals(doc, totals, 126, tableY);
  addFooter(doc, profile);
  doc.save(`${sanitizeFilename(fileName, documentNumber)}.pdf`);
};

export const generateDealInvoicePdf = ({ profile, deal, currencyInfo, convertAmount }) => {
  const convert = convertAmount || ((value) => value);
  const fmt = (value) => money(convert(value), currencyInfo);
  const taxRate = Number(deal.tax_rate ?? profile.taxRate ?? 0);
  const total = Number(deal.value || 0);
  const subtotal = roundMoney(total / (1 + taxRate / 100));
  const taxAmount = roundMoney(total - subtotal);

  buildInvoice({
    profile,
    title: 'CRM Invoice',
    documentNumber: deal.document_number || `CRM-${String(deal.id || '').slice(0, 8).toUpperCase()}`,
    documentDate: deal.invoice_date || deal.expected_close_date || deal.created_date,
    currencyInfo,
    customerName: deal.contact_name || 'Client',
    customerLines: [deal.stage ? `Stage: ${deal.stage}` : '', deal.expected_close_date ? `Close: ${deal.expected_close_date}` : ''],
    metaLines: [deal.title || 'CRM deal', deal.notes || ''],
    items: [
      {
        description: deal.title || 'CRM engagement',
        quantity: '1',
        unitPrice: fmt(subtotal),
        amount: fmt(subtotal),
      },
    ],
    totals: [
      { label: 'Subtotal', value: fmt(subtotal) },
      { label: `${profile.gstNumber ? 'GST' : profile.vatNumber ? 'VAT' : 'Tax'} (${taxRate}%)`, value: fmt(taxAmount) },
      { label: 'Grand Total', value: fmt(total), emphasis: true },
    ],
    fileName: deal.title || 'crm-invoice',
  });
};

const isPresent = (value) => value !== undefined && value !== null && value !== '';

// Works out subtotal, tax and grand total for a sale. The grand total is always total_amount
// (tax-inclusive) when it is stored, so tax is never added on top of an amount that already includes it.
const deriveSaleAmounts = (sale, taxRate) => {
  if (isPresent(sale.subtotal)) {
    const subtotal = roundMoney(sale.subtotal);
    const taxAmount = isPresent(sale.tax_amount)
      ? roundMoney(sale.tax_amount)
      : roundMoney((subtotal * taxRate) / 100);
    const total = isPresent(sale.total_amount) ? roundMoney(sale.total_amount) : roundMoney(subtotal + taxAmount);
    return { subtotal, taxAmount, total };
  }

  const total = isPresent(sale.total_amount) ? roundMoney(sale.total_amount) : 0;
  if (isPresent(sale.tax_amount)) {
    const taxAmount = roundMoney(sale.tax_amount);
    return { subtotal: roundMoney(total - taxAmount), taxAmount, total };
  }
  if (taxRate > 0) {
    const subtotal = roundMoney(total / (1 + taxRate / 100));
    return { subtotal, taxAmount: roundMoney(total - subtotal), total };
  }
  return { subtotal: total, taxAmount: 0, total };
};

export const generateSaleInvoicePdf = ({ profile, sale, currencyInfo, convertAmount }) => {
  const convert = convertAmount || ((value) => value);
  const fmt = (value) => money(convert(value), currencyInfo);
  const taxRate = Number(sale.tax_rate ?? profile.taxRate ?? 0);
  const { subtotal, taxAmount, total } = deriveSaleAmounts(sale, taxRate);

  const quantity = Number(sale.quantity || 1);
  const unitPrice = isPresent(sale.unit_price)
    ? Number(sale.unit_price)
    : (quantity > 0 ? subtotal / quantity : subtotal);
  const lineTotal = roundMoney(unitPrice * quantity);
  const isTaxInclusiveUnit = taxAmount > 0
    && Math.abs(lineTotal - subtotal) > 0.01
    && Math.abs(lineTotal - total) <= 0.02;
  const hasLineMismatch = !isTaxInclusiveUnit && Math.abs(lineTotal - subtotal) > 0.01;

  const tableHead = isTaxInclusiveUnit
    ? ['Description', 'Qty', 'Unit Price (incl. tax)', 'Net Amount']
    : ['Description', 'Qty', 'Unit Price', 'Amount'];
  const pricingNote = isTaxInclusiveUnit
    ? 'Unit price includes tax (net amount shown)'
    : hasLineMismatch
      ? 'Amount reflects stored net subtotal'
      : '';

  buildInvoice({
    profile,
    title: 'Sales Invoice',
    documentNumber: sale.invoice_number || `SALE-${String(sale.id || '').slice(0, 8).toUpperCase()}`,
    documentDate: sale.sale_date,
    currencyInfo,
    customerName: sale.customer_name || 'Walk-in Customer',
    customerLines: [sale.sale_date ? `Sale Date: ${sale.sale_date}` : '', sale.channel ? `Channel: ${sale.channel}` : ''],
    metaLines: [sale.product_name || 'Product sale', sale.notes || pricingNote],
    tableHead,
    items: [
      {
        description: sale.product_name || 'Product',
        quantity: String(quantity),
        unitPrice: fmt(unitPrice),
        amount: fmt(subtotal),
      },
    ],
    totals: [
      { label: 'Subtotal', value: fmt(subtotal) },
      { label: `${profile.gstNumber ? 'GST' : profile.vatNumber ? 'VAT' : 'Tax'} (${taxRate}%)`, value: fmt(taxAmount) },
      { label: 'Grand Total', value: fmt(total), emphasis: true },
    ],
    fileName: sale.product_name || 'sales-invoice',
  });
};

export const generateQuotePdf = ({ profile, quote, currencyInfo, convertAmount }) => {
  const convert = convertAmount || ((value) => value);
  const fmt = (value) => money(convert(value), currencyInfo);
  const taxRate = Number(quote.tax_rate ?? profile.taxRate ?? 0);

  buildInvoice({
    profile,
    title: 'Quote',
    documentNumber: quote.document_number || `QT-${String(quote.id || '').slice(0, 8).toUpperCase()}`,
    documentDate: quote.quote_date,
    currencyInfo,
    customerName: quote.customer_name || 'Customer',
    customerLines: [quote.quote_date ? `Quote Date: ${quote.quote_date}` : '', quote.valid_until ? `Valid Until: ${quote.valid_until}` : ''],
    metaLines: [quote.title || 'Quote', quote.notes || ''],
    items: [
      {
        description: quote.title || 'Quoted services',
        quantity: '1',
        unitPrice: fmt(quote.subtotal),
        amount: fmt(quote.subtotal),
      },
    ],
    totals: [
      { label: 'Subtotal', value: fmt(quote.subtotal) },
      { label: `${profile.gstNumber ? 'GST' : profile.vatNumber ? 'VAT' : 'Tax'} (${taxRate}%)`, value: fmt(quote.tax_amount) },
      { label: 'Discount', value: fmt(quote.discount_amount || 0) },
      { label: 'Grand Total', value: fmt(quote.total_amount), emphasis: true },
    ],
    fileName: quote.document_number || 'quote',
  });
};

export const generateSalesOrderInvoicePdf = ({ profile, order, currencyInfo, convertAmount }) => {
  const convert = convertAmount || ((value) => value);
  const fmt = (value) => money(convert(value), currencyInfo);
  const taxRate = Number(order.tax_rate ?? profile.taxRate ?? 0);

  buildInvoice({
    profile,
    title: 'Sales Order',
    documentNumber: order.document_number || `SO-${String(order.id || '').slice(0, 8).toUpperCase()}`,
    documentDate: order.order_date,
    currencyInfo,
    customerName: order.customer_name || 'Customer',
    customerLines: [order.order_date ? `Order Date: ${order.order_date}` : '', order.status ? `Status: ${order.status}` : ''],
    metaLines: [order.title || 'Sales order', order.notes || ''],
    items: [
      {
        description: order.title || 'Sales order',
        quantity: '1',
        unitPrice: fmt(order.subtotal),
        amount: fmt(order.subtotal),
      },
    ],
    totals: [
      { label: 'Subtotal', value: fmt(order.subtotal) },
      { label: `${profile.gstNumber ? 'GST' : profile.vatNumber ? 'VAT' : 'Tax'} (${taxRate}%)`, value: fmt(order.tax_amount) },
      { label: 'Discount', value: fmt(order.discount_amount || 0) },
      { label: 'Grand Total', value: fmt(order.total_amount), emphasis: true },
    ],
    fileName: order.document_number || 'sales-order',
  });
};

export const exportPurchaseOrderPdf = (po, supplier = {}, profile = {}, formatMoney) => {
  const safePo = po || {};
  const safeSupplier = supplier || {};
  const safeProfile = profile || {};
  const fmt = typeof formatMoney === 'function'
    ? (value) => safePdfText(formatMoney(value))
    : (value) => money(value, safePo.currencyInfo);

  const quantity = Number(safePo.quantity || 1);
  const unitCost = isPresent(safePo.unit_cost)
    ? Number(safePo.unit_cost)
    : (quantity > 0 ? Number(safePo.total_amount || 0) / quantity : 0);
  const total = isPresent(safePo.total_amount)
    ? roundMoney(safePo.total_amount)
    : roundMoney(quantity * unitCost);
  const taxRate = Number(safePo.tax_rate ?? 0);
  const hasExplicitTax = isPresent(safePo.tax_amount) || safePo.tax_rate !== undefined;
  const subtotal = isPresent(safePo.subtotal)
    ? roundMoney(safePo.subtotal)
    : hasExplicitTax && isPresent(safePo.tax_amount)
      ? roundMoney(total - Number(safePo.tax_amount))
      : taxRate > 0
        ? roundMoney(total / (1 + taxRate / 100))
        : total;
  const taxAmount = isPresent(safePo.tax_amount)
    ? roundMoney(safePo.tax_amount)
    : roundMoney(total - subtotal);

  const documentNumber = safePo.document_number || `PO-${String(safePo.id || '').slice(0, 8).toUpperCase()}`;
  const supplierLines = [
    safeSupplier.email || safePo.supplier_email || '',
    safeSupplier.phone || safePo.supplier_phone || '',
    safeSupplier.payment_terms ? `Terms: ${safeSupplier.payment_terms}` : '',
  ].filter(Boolean);

  const metaLines = [
    safePo.expected_date ? `Expected: ${safePo.expected_date}` : '',
    safePo.status ? `Status: ${safePo.status}` : '',
    safePo.payment_status ? `Payment: ${safePo.payment_status}` : '',
  ].filter(Boolean);

  const totals = [
    { label: 'Subtotal', value: fmt(subtotal) },
    ...(hasExplicitTax
      ? [{ label: `${safeProfile.gstNumber ? 'GST' : safeProfile.vatNumber ? 'VAT' : 'Tax'} (${taxRate}%)`, value: fmt(taxAmount) }]
      : []),
    { label: 'Total', value: fmt(total), emphasis: true },
  ];

  buildInvoice({
    profile: safeProfile,
    title: 'Purchase Order',
    documentNumber,
    documentDate: safePo.order_date,
    partyLabel: 'Supplier',
    customerName: safeSupplier.name || safePo.supplier_name || 'Supplier',
    customerLines: supplierLines,
    metaLines,
    items: [
      {
        description: safePo.product_name || safePo.title || 'Purchase item',
        quantity: String(quantity),
        unitPrice: fmt(unitCost),
        amount: fmt(subtotal),
      },
    ],
    totals,
    fileName: documentNumber || 'purchase-order',
  });
};
