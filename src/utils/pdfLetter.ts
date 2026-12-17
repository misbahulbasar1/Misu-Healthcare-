import { jsPDF } from 'jspdf';
import QRCode from 'qrcode';
import type { Appointment, TestReport } from '../types/misu.js';
import { formatIstDateTime } from './cancellation.js';

export async function generateQrDataUrl(payload: string): Promise<string> {
  return QRCode.toDataURL(payload, {
    width: 240,
    margin: 1,
    color: { dark: '#0F172A', light: '#FFFFFF' },
  });
}

export async function downloadAppointmentLetterPdf(appointment: Appointment): Promise<void> {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const qrDataUrl = await generateQrDataUrl(
    JSON.stringify({
      appointmentId: appointment.id,
      date: appointment.date,
      slot: appointment.slotNumber,
      doctor: appointment.doctorName,
      paymentId: appointment.paymentId || appointment.upiTransactionId,
      status: appointment.status,
    })
  );

  // Header band
  doc.setFillColor(13, 148, 136);
  doc.rect(0, 0, 595, 96, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(22);
  doc.text('Misu Healthcare', 40, 44);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(11);
  doc.text('Official Appointment Letter & Check-In Pass', 40, 68);

  // Status badge in header
  const badgeText =
    appointment.status === 'cancelled'
      ? appointment.refundStatus === 'refunded'
        ? 'CANCELLED · REFUNDED'
        : appointment.refundStatus === 'refund_initiated'
          ? 'CANCELLED · REFUND INITIATED'
          : 'CANCELLED · NO REFUND'
      : appointment.status === 'no_show'
        ? 'NO-SHOW'
        : appointment.status === 'completed'
          ? 'COMPLETED · PAID'
          : 'FEES PAID';

  const isGreen =
    appointment.status !== 'cancelled' &&
    appointment.status !== 'no_show' &&
    appointment.paymentStatus === 'fees_paid';
  doc.setFillColor(isGreen ? 5 : 225, isGreen ? 150 : 29, isGreen ? 105 : 72);
  doc.roundedRect(365, 28, 190, 36, 6, 6, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.text(badgeText, 460, 50, { align: 'center' });

  // Appointment ID + Booked on + QR Code
  doc.setTextColor(15, 23, 42);
  doc.setFontSize(10.5);
  doc.setFont('helvetica', 'bold');
  doc.text('Appointment ID', 40, 126);
  doc.setFont('courier', 'bold');
  doc.setFontSize(15);
  doc.text(appointment.id, 40, 146);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.text('Booked on (IST)', 40, 174);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(11.5);
  doc.text(appointment.bookedAtIst || formatIstDateTime(appointment.createdAt), 40, 192);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.text('Appointment Date & Arrival Slot', 40, 218);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(12.5);
  doc.text(
    `${appointment.date}  |  Slot #${appointment.slotNumber} (Est. ${appointment.estimatedTime})`,
    40,
    236
  );

  // QR image on right
  doc.addImage(qrDataUrl, 'PNG', 435, 114, 120, 120);
  doc.setFontSize(8.5);
  doc.setTextColor(100, 116, 139);
  doc.text('Scan at reception for check-in', 495, 246, { align: 'center' });

  // Divider
  doc.setDrawColor(226, 232, 240);
  doc.line(40, 262, 555, 262);

  let y = 288;
  const writeRow = (label: string, value: string) => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(100, 116, 139);
    doc.text(label, 40, y);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(11.5);
    doc.setTextColor(15, 23, 42);
    const lines = doc.splitTextToSize(value, 355);
    doc.text(lines, 195, y);
    y += Math.max(22, lines.length * 15 + 9);
  };

  writeRow('Doctor', `${appointment.doctorName} (${appointment.doctorQualification})`);
  writeRow('Specialization', appointment.doctorSpecialization);
  writeRow('Hospital / Clinic', appointment.providerName);
  writeRow('Address', appointment.providerAddress);
  writeRow(
    'Directions Map Link',
    `https://www.google.com/maps/search/?api=1&query=${appointment.providerLat},${appointment.providerLng}`
  );

  doc.line(40, y, 555, y);
  y += 22;

  writeRow('Patient Name', appointment.patientName);
  writeRow('Date of Birth', appointment.patientDob || 'Not specified');
  writeRow('Phone Number', appointment.patientPhone);
  if (appointment.reason) {
    writeRow('Reason for Visit', appointment.reason);
  }

  doc.line(40, y, 555, y);
  y += 22;

  writeRow('Appointment Fee Paid', `INR ${appointment.fee}`);
  writeRow(
    'Payment Status',
    appointment.status === 'cancelled'
      ? appointment.refundStatus === 'refunded'
        ? 'Fees Paid -> Refunded to original payment method'
        : appointment.refundStatus === 'refund_initiated'
          ? 'Fees Paid -> Refund Initiated'
          : 'Fees Paid (Cancelled past 2-hour cutoff · No refund)'
      : 'Fees Paid (Gateway Verified)'
  );
  if (appointment.paymentId || appointment.upiTransactionId) {
    writeRow('Payment / Txn ID', appointment.paymentId || appointment.upiTransactionId || 'Verified');
  }
  if (appointment.paymentGatewayOrderId) {
    writeRow('Gateway Order ID', appointment.paymentGatewayOrderId);
  }
  writeRow('Payment Method', appointment.paymentMethod || 'UPI');
  writeRow(
    'Payment Date & Time',
    appointment.paidAtIst ||
      (appointment.paidAt ? formatIstDateTime(appointment.paidAt) : appointment.bookedAtIst || formatIstDateTime(appointment.createdAt))
  );

  // Footer disclaimer
  doc.setFontSize(9);
  doc.setTextColor(100, 116, 139);
  doc.text(
    'Disclaimer: Misu connects patients with verified healthcare providers and does not provide medical advice.',
    40,
    785
  );
  doc.text(
    'Please arrive 10 minutes before your estimated slot time. Free cancellation up to 2 hours before slot time.',
    40,
    800
  );

  doc.save(`Misu-Appointment-${appointment.id}.pdf`);
}

function paintDemoWatermarkAndFooter(doc: jsPDF): void {
  const totalPages = doc.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    // Diagonal watermark across every page
    doc.saveGraphicsState();
    doc.setTextColor(220, 38, 38);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(22);
    doc.text('DEMO REPORT - SAMPLE DATA - NOT A REAL MEDICAL REPORT', 298, 430, {
      align: 'center',
      angle: 38,
    });
    doc.setFontSize(14);
    doc.text('SAMPLE DATA · FOR DEMONSTRATION ONLY', 298, 220, {
      align: 'center',
      angle: 38,
    });
    doc.restoreGraphicsState();

    // Footer on every page
    doc.setDrawColor(226, 232, 240);
    doc.line(40, 792, 555, 792);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(100, 116, 139);
    doc.text('Sample report for demonstration only.', 40, 810);
    doc.setFont('helvetica', 'normal');
    doc.text(`Misu Demo Diagnostics · Page ${i} of ${totalPages}`, 555, 810, { align: 'right' });
  }
}

export function buildDemoReportPdfDoc(report: TestReport): jsPDF {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const kind =
    report.demoKind ||
    (report.testCategory.toLowerCase().includes('blood')
      ? 'blood'
      : report.testCategory.toLowerCase().includes('urine')
        ? 'urine'
        : report.testCategory.toLowerCase().includes('x-ray')
          ? 'xray'
          : report.testCategory.toLowerCase().includes('ct')
            ? 'ct'
            : 'mri');

  const reviewerName =
    kind === 'blood' || kind === 'urine' ? 'Dr. Demo Pathologist' : 'Dr. Demo Radiologist';

  // Top Header
  doc.setFillColor(15, 118, 110);
  doc.rect(0, 0, 595, 84, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(20);
  doc.text('Misu Demo Diagnostics', 40, 38);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10.5);
  doc.text('Demonstration Diagnostic Center · Clearly Fictional Sample Data', 40, 60);

  doc.setFillColor(245, 158, 11);
  doc.roundedRect(435, 24, 120, 32, 6, 6, 'F');
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text('DEMO SAMPLE', 495, 44, { align: 'center' });

  // Patient & Sample Banner
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(40, 102, 515, 76, 8, 8, 'FD');

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text(`Patient: ${report.patientName || 'Demo Patient'}`, 54, 124);
  doc.text(`Test Code: ${report.testCode}`, 330, 124);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text(`DOB: ${report.patientDob || '1990-01-01'} (Fictional Sample)`, 54, 144);
  doc.text(`Category: ${report.testCategory}`, 330, 144);
  doc.text(`Reviewed by: ${reviewerName} (Sample ID: DEMO-0000)`, 54, 164);
  doc.text(`Issued (IST): ${formatIstDateTime(report.updatedAt)}`, 330, 164);

  // Report Title
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(15, 23, 42);
  doc.text(report.testName, 40, 210);

  let y = 236;

  const drawTable = (
    headers: [string, string, string, string, string],
    rows: Array<[string, string, string, string, string]>
  ) => {
    const cols = [40, 230, 305, 370, 480];
    doc.setFillColor(226, 232, 240);
    doc.rect(40, y - 14, 515, 22, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(30, 41, 59);
    headers.forEach((h, idx) => doc.text(h, cols[idx] + 4, y));
    y += 20;

    rows.forEach((row, rIdx) => {
      if (rIdx % 2 === 1) {
        doc.setFillColor(248, 250, 252);
        doc.rect(40, y - 13, 515, 20, 'F');
      }
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9.5);
      doc.setTextColor(15, 23, 42);
      row.forEach((cell, idx) => {
        if (idx === 4 && (cell === 'High' || cell === 'Low')) {
          doc.setFont('helvetica', 'bold');
          doc.setTextColor(220, 38, 38);
        } else {
          doc.setFont('helvetica', 'normal');
          doc.setTextColor(15, 23, 42);
        }
        doc.text(cell, cols[idx] + 4, y);
      });
      y += 20;
    });
  };

  if (kind === 'blood') {
    drawTable(
      ['Parameter', 'Result', 'Unit', 'Reference Range', 'High/Low Flag'],
      [
        ['Hemoglobin (Hb)', '11.4', 'g/dL', '12.0 – 16.0', 'Low'],
        ['Total WBC Count', '11,800', '/cu.mm', '4,000 – 11,000', 'High'],
        ['RBC Count', '4.35', 'mill/cu.mm', '4.2 – 5.4', 'Normal'],
        ['Platelet Count', '245,000', '/cu.mm', '150,000 – 410,000', 'Normal'],
        ['Hematocrit (PCV)', '36.2', '%', '36.0 – 46.0', 'Normal'],
        ['MCV', '83.2', 'fL', '80.0 – 96.0', 'Normal'],
        ['Neutrophils', '68', '%', '40 – 75', 'Normal'],
        ['Lymphocytes', '24', '%', '20 – 45', 'Normal'],
        ['Fasting Blood Glucose', '108', 'mg/dL', '70 – 99', 'High'],
        ['Serum Creatinine', '0.9', 'mg/dL', '0.6 – 1.2', 'Normal'],
        ['Total Cholesterol', '184', 'mg/dL', '< 200', 'Normal'],
      ]
    );
    y += 16;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text('Pathologist Note (Demo Data)', 40, y);
    y += 18;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.text(
      doc.splitTextToSize(
        'Mildly low sample hemoglobin and borderline elevated WBC/fasting glucose shown strictly for UI table and PDF testing. Not a clinical diagnosis.',
        515
      ),
      40,
      y
    );
  } else if (kind === 'urine') {
    const sections: Array<{ title: string; rows: Array<[string, string, string, string, string]> }> = [
      {
        title: '1. Physical Examination',
        rows: [
          ['Colour', 'Pale Yellow', 'Visual', 'Pale Yellow', 'Normal'],
          ['Appearance', 'Clear', 'Visual', 'Clear', 'Normal'],
          ['Specific Gravity', '1.018', 'Ratio', '1.005 – 1.030', 'Normal'],
          ['pH Reaction', '6.0', 'pH', '4.6 – 8.0', 'Normal'],
        ],
      },
      {
        title: '2. Chemical Examination',
        rows: [
          ['Urine Protein / Albumin', 'Absent', 'Qual.', 'Absent', 'Normal'],
          ['Urine Glucose (Sugar)', 'Absent', 'Qual.', 'Absent', 'Normal'],
          ['Ketone Bodies', 'Absent', 'Qual.', 'Absent', 'Normal'],
          ['Bile Salts & Pigments', 'Absent', 'Qual.', 'Absent', 'Normal'],
        ],
      },
      {
        title: '3. Microscopic Examination',
        rows: [
          ['Pus Cells (WBC)', '1 – 2', '/hpf', '0 – 5 /hpf', 'Normal'],
          ['Red Blood Cells', 'Nil', '/hpf', '0 – 2 /hpf', 'Normal'],
          ['Epithelial Cells', '2 – 3', '/hpf', '0 – 5 /hpf', 'Normal'],
          ['Casts & Crystals', 'None Seen', '/lpf', 'Absent', 'Normal'],
        ],
      },
    ];
    for (const sec of sections) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      doc.setTextColor(15, 118, 110);
      doc.text(sec.title, 40, y);
      y += 22;
      drawTable(['Parameter', 'Result', 'Unit', 'Reference Range', 'High/Low Flag'], sec.rows);
      y += 14;
    }
  } else {
    // Imaging reports: X-Ray, CT Scan, MRI
    const copyByKind = {
      xray: {
        technique:
          'Digital Chest X-Ray Postero-Anterior (PA) erect inspiration view acquired on standard DR console (sample demo parameters).',
        findings:
          '• Both lung fields appear clear in this fictional demonstration template without focal consolidation.\n• Cardiac silhouette size and mediastinal contours appear within normal cardiothoracic ratio.\n• Both costophrenic angles are sharp. Bony thoracic cage and diaphragmatic domes appear unremarkable.',
        impression:
          'DEMO IMAGING SUMMARY: Normal sample PA chest radiograph study for platform demonstration only.',
        boxCaption: 'Image placeholder (Sample Chest X-Ray PA Image Area)',
      },
      ct: {
        technique:
          'Non-contrast axial helical CT Brain (Plain) with 5 mm contiguous slices from skull base to vertex and multiplanar reconstructions (demo protocol).',
        findings:
          '• Cerebral parenchyma shows preserved grey-white matter differentiation in this fictional demo study.\n• Ventricular system, basal cisterns, and cortical sulci are symmetrical with no midline shift.\n• Visualized paranasal sinuses and calvarium demonstrate normal attenuation.',
        impression:
          'DEMO IMAGING SUMMARY: Unremarkable sample plain CT Head template generated strictly for demonstration.',
        boxCaption: 'Image placeholder (Sample CT Head Plain Slice Area)',
      },
      mri: {
        technique:
          'Multiplanar MRI Brain protocol using T1W, T2W, FLAIR, and DWI sequences (1.5T demonstration template, no IV contrast).',
        findings:
          '• No acute restricted diffusion on DWI or focal parenchymal signal abnormality on FLAIR sequences.\n• Posterior fossa structures, brainstem, cerebellum, and corpus callosum appear normal.\n• Major intracranial flow voids are preserved in this sample template.',
        impression:
          'DEMO IMAGING SUMMARY: Normal sample MRI Brain study for demonstration of report viewing and download.',
        boxCaption: 'Image placeholder (Sample MRI Brain Sequence Area)',
      },
    }[kind === 'xray' ? 'xray' : kind === 'ct' ? 'ct' : 'mri'];

    const writeBlock = (heading: string, body: string) => {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      doc.setTextColor(15, 118, 110);
      doc.text(heading, 40, y);
      y += 16;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(10.5);
      doc.setTextColor(15, 23, 42);
      const lines = doc.splitTextToSize(body, 515);
      doc.text(lines, 40, y);
      y += lines.length * 14 + 14;
    };

    writeBlock('Technique / Sequences', copyByKind.technique);
    writeBlock('Findings', copyByKind.findings);
    writeBlock('Impression', copyByKind.impression);

    // Grey box labelled "Image placeholder"
    doc.setFillColor(226, 232, 240);
    doc.setDrawColor(148, 163, 184);
    doc.roundedRect(40, y + 6, 515, 170, 8, 8, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.setTextColor(71, 85, 105);
    doc.text('Image placeholder', 298, y + 86, { align: 'center' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.text(copyByKind.boxCaption, 298, y + 106, { align: 'center' });
  }

  paintDemoWatermarkAndFooter(doc);
  return doc;
}

export function generateDemoReportPdfBuffer(report: TestReport): Buffer {
  const doc = buildDemoReportPdfDoc(report);
  const arr = doc.output('arraybuffer');
  return Buffer.from(arr);
}

export function downloadTestReportPdf(report: TestReport): void {
  if (report.isDemo) {
    const doc = buildDemoReportPdfDoc(report);
    doc.save(`Misu-Demo-Report-${report.testCode}.pdf`);
    return;
  }

  if (report.reportDataUrl) {
    const a = document.createElement('a');
    a.href = report.reportDataUrl;
    a.download = report.reportFileName || `${report.testCode}.pdf`;
    a.click();
    return;
  }

  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  doc.setFillColor(2, 132, 199);
  doc.rect(0, 0, 595, 84, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(20);
  doc.text(report.providerName, 40, 42);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(11);
  doc.text('Diagnostic Medical Test Report — Delivered via Misu', 40, 64);

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text(report.testName, 40, 124);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(11);
  doc.text(`Test Code: ${report.testCode}`, 40, 152);
  doc.text(`Category: ${report.testCategory}`, 40, 172);
  doc.text(`Patient: ${report.patientName}  |  DOB: ${report.patientDob}`, 40, 192);
  doc.text(`Issued: ${formatIstDateTime(report.updatedAt)}`, 40, 212);

  doc.setDrawColor(203, 213, 225);
  doc.line(40, 232, 555, 232);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text('Clinical Findings & Summary', 40, 260);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(11);
  const summaryLines = doc.splitTextToSize(
    report.reportSummary || 'Report verified and signed by the diagnostic laboratory.',
    515
  );
  doc.text(summaryLines, 40, 286);

  doc.setFontSize(9);
  doc.setTextColor(100, 116, 139);
  doc.text(
    'This report is confidential medical information protected under India DPDP Act 2023 guidelines.',
    40,
    790
  );

  doc.save(report.reportFileName || `Misu-Report-${report.testCode}.pdf`);
}
