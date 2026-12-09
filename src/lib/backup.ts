import { makeFullBackup, parseFullBackup, restoreFullBackup, type FullBackup } from './fullBackup';
import {
  Directory,
  Encoding,
  Filesystem,
} from '@capacitor/filesystem';

import {
  uploadBackupObjectToDrive,
} from '@/lib/googleDrive';

const BACKUP_FOLDER =
  'BAAKR_PRO_BACKUPS';

const DAILY_DRIVE_MARKER =
  'bakr_drive_daily_uploaded';

const WEEKLY_DRIVE_MARKER =
  'bakr_drive_weekly_uploaded';

export type BackupType =
  | 'daily'
  | 'weekly'
  | 'manual'
  | 'before_restore';

export type BackupFile = {
  app:
    | 'BAKR PRO'
    | 'BAAKR PRO';

  version: 2;
  fullChecksum?: string;

  createdAt: string;

  type: BackupType;

  data: Record<string, string>;
};

export type SavedBackup = {
  fileName: string;
  backup: BackupFile;
};

/* ==============================
   معرفة بيانات التطبيق
============================== */

function toFullBackup(backup:BackupFile):FullBackup{
  if(typeof backup.fullChecksum!=='string')throw new Error('هذه نسخة محلية قديمة لا تشمل قاعدة الحسابات الحالية. استخدم نسخة BAKR PRO الشاملة للاستعادة الآمنة.');
  return parseFullBackup(JSON.stringify({app:'BAKR PRO',format:'bakr-pro-full-v2',createdAt:backup.createdAt,items:Object.keys(backup.data).length,checksum:backup.fullChecksum,data:backup.data}));
}
async function makeBackup(type:BackupType):Promise<BackupFile>{
  const full=await makeFullBackup();
  const result:BackupFile={app:'BAKR PRO',version:2,createdAt:full.createdAt,type,data:full.data,fullChecksum:full.checksum};
  toFullBackup(result);
  return result;
}

/* ==============================
   تجهيز المجلد
============================== */

async function ensureBackupFolder() {
  try {
    await Filesystem.mkdir({
      path: BACKUP_FOLDER,
      directory: Directory.Data,
      recursive: true,
    });
  } catch {
    // المجلد موجود مسبقًا
  }
}

/* ==============================
   كتابة ملف النسخة
============================== */

async function writeBackupFile(
  fileName: string,
  backup: BackupFile
) {
  await ensureBackupFolder();

  validateBackup(backup);
  const raw=JSON.stringify(backup);
  const opts={path:`${BACKUP_FOLDER}/${fileName}`,directory:Directory.Data,encoding:Encoding.UTF8};
  await Filesystem.writeFile({...opts,data:raw,recursive:true});
  const check=await Filesystem.readFile(opts);
  if(check.data!==raw)throw new Error('تعذر التحقق من ملف النسخة الاحتياطية');

}

/* ==============================
   قراءة ملف النسخة
============================== */

async function readBackupFile(
  fileName: string
): Promise<BackupFile> {
  const result =
    await Filesystem.readFile({
      path:
        `${BACKUP_FOLDER}/${fileName}`,

      directory:
        Directory.Data,

      encoding:
        Encoding.UTF8,
    });

  const text =
    typeof result.data === 'string'
      ? result.data
      : '';

  const backup =
    JSON.parse(text) as BackupFile;

  validateBackup(backup);

  return backup;
}

/* ==============================
   التحقق من النسخة
============================== */

function validateBackup(
  backup: BackupFile
): void {
  const validApp =
    backup?.app === 'BAKR PRO' ||
    backup?.app === 'BAAKR PRO';

  if (
    !backup ||
    !validApp ||
    !backup.data ||
    typeof backup.data !== 'object' || Array.isArray(backup.data) || Object.values(backup.data).some(v=>typeof v!=='string')
  ) {
    throw new Error(
      'ملف النسخة الاحتياطية غير صالح'
    );
  }
  if(backup.fullChecksum!==undefined)toFullBackup(backup);
}

/* ==============================
   التاريخ
============================== */

function dateId() {
  const date = new Date();

  const year =
    date.getFullYear();

  const month =
    String(
      date.getMonth() + 1
    ).padStart(2, '0');

  const day =
    String(
      date.getDate()
    ).padStart(2, '0');

  return `${year}-${month}-${day}`;
}

function dateTimeId() {
  const date = new Date();

  const year =
    date.getFullYear();

  const month =
    String(
      date.getMonth() + 1
    ).padStart(2, '0');

  const day =
    String(
      date.getDate()
    ).padStart(2, '0');

  const hour =
    String(
      date.getHours()
    ).padStart(2, '0');

  const minute =
    String(
      date.getMinutes()
    ).padStart(2, '0');

  const second =
    String(
      date.getSeconds()
    ).padStart(2, '0');

  return (
    `${year}-${month}-${day}` +
    `_${hour}-${minute}-${second}`
  );
}

/* ==============================
   رقم الأسبوع
============================== */

function weekId() {
  const date = new Date();

  const firstDay =
    new Date(
      date.getFullYear(),
      0,
      1
    );

  const days =
    Math.floor(
      (
        date.getTime() -
        firstDay.getTime()
      ) / 86400000
    );

  const week =
    Math.ceil(
      (
        days +
        firstDay.getDay() +
        1
      ) / 7
    );

  return (
    `${date.getFullYear()}` +
    `-W${String(week).padStart(
      2,
      '0'
    )}`
  );
}

/* ==============================
   أسماء الملفات
============================== */

function dailyFileName() {
  return `daily-${dateId()}-full.json`;
}

function weeklyFileName() {
  return `weekly-${weekId()}-full.json`;
}

function manualFileName() {
  return (
    `BAKR-PRO-BACKUP-` +
    `${dateTimeId()}.json`
  );
}

function beforeRestoreFileName() {
  return (
    `before-restore-` +
    `${Date.now()}.json`
  );
}

function dailyDriveFileName() {
  return (
    `BAKR-PRO-DAILY-` +
    `${dateId()}.json`
  );
}

function weeklyDriveFileName() {
  return (
    `BAKR-PRO-WEEKLY-` +
    `${weekId()}.json`
  );
}

/* ==============================
   هل الملف موجود؟
============================== */

async function fileExists(
  fileName: string
): Promise<boolean> {
  try {
    await Filesystem.stat({
      path:
        `${BACKUP_FOLDER}/${fileName}`,

      directory:
        Directory.Data,
    });

    return true;
  } catch {
    return false;
  }
}

/* ==============================
   قائمة الملفات
============================== */

async function listFileNames():
  Promise<string[]> {
  await ensureBackupFolder();

  try {
    const result =
      await Filesystem.readdir({
        path: BACKUP_FOLDER,
        directory: Directory.Data,
      });

    return result.files
      .map(
        (file) => file.name
      )
      .filter(
        (name) =>
          name.endsWith('.json')
      );
  } catch {
    return [];
  }
}

/* ==============================
   الاحتفاظ بآخر عدد
============================== */

export async function createDailyBackup() {
  const fileName =
    dailyFileName();

  if (
    !(await fileExists(fileName))
  ) {
    const backup =
      await makeBackup('daily');

    await writeBackupFile(
      fileName,
      backup
    );
  }

  // Retain backups until the user explicitly deletes them.

  return true;
}

/* ==============================
   نسخة أسبوعية محلية
============================== */

export async function createWeeklyBackup() {
  const fileName =
    weeklyFileName();

  if (
    !(await fileExists(fileName))
  ) {
    const backup =
      await makeBackup('weekly');

    await writeBackupFile(
      fileName,
      backup
    );
  }

  // Retain backups until the user explicitly deletes them.

  return true;
}

/* ==============================
   رفع اليومية إلى Google Drive
   محفوظة للاستخدام اليدوي لاحقًا
============================== */

async function uploadDailyBackupToDrive() {
  const today =
    dateId();

  const alreadyUploaded =
    localStorage.getItem(
      DAILY_DRIVE_MARKER
    );

  if (
    alreadyUploaded === today
  ) {
    return true;
  }

  const fileName =
    dailyFileName();

  const backup =
    await readBackupFile(fileName);

  await uploadBackupObjectToDrive(
    dailyDriveFileName(),
    backup
  );

  localStorage.setItem(
    DAILY_DRIVE_MARKER,
    today
  );

  return true;
}

/* ==============================
   رفع الأسبوعية إلى Google Drive
   محفوظة للاستخدام اليدوي لاحقًا
============================== */

async function uploadWeeklyBackupToDrive() {
  const currentWeek =
    weekId();

  const alreadyUploaded =
    localStorage.getItem(
      WEEKLY_DRIVE_MARKER
    );

  if (
    alreadyUploaded === currentWeek
  ) {
    return true;
  }

  const fileName =
    weeklyFileName();

  const backup =
    await readBackupFile(fileName);

  await uploadBackupObjectToDrive(
    weeklyDriveFileName(),
    backup
  );

  localStorage.setItem(
    WEEKLY_DRIVE_MARKER,
    currentWeek
  );

  return true;
}

/* ==============================
   النسخ التلقائي المحلي

   مهم:
   لا يحتاج إنترنت
   لا يسجل دخول Google
   لا يرفع إلى Drive
============================== */

export async function runAutomaticBackup() {
  try {
    // حفظ نسخة يومية على الجهاز
    await createDailyBackup();

    // حفظ نسخة أسبوعية على الجهاز
    await createWeeklyBackup();

    // لا يتم الاتصال بـ Google Drive هنا.
    // رفع Drive سيكون من زر منفصل.

    return true;
  } catch (error) {
    console.error(
      'خطأ في النسخ الاحتياطي المحلي التلقائي',
      error
    );

    return false;
  }
}

/* ==============================
   نسخة يدوية
============================== */

export async function createManualBackup() {
  const backup =
    await makeBackup('manual');

  const fileName =
    manualFileName();

  await writeBackupFile(
    fileName,
    backup
  );

  return {
    fileName,
    backup,
  };
}

/* ==============================
   نسخة قبل الاستعادة
============================== */

export async function restoreBackup(
  backup: BackupFile
) {
  validateBackup(backup);

  await restoreFullBackup(toFullBackup(backup));

  return true;
}

/* ==============================
   جلب النسخ
============================== */

export async function getSavedBackups():
  Promise<SavedBackup[]> {
  const names =
    await listFileNames();

  const backups:
    SavedBackup[] = [];

  for (
    const fileName of names
  ) {
    try {
      const backup =
        await readBackupFile(
          fileName
        );

      backups.push({
        fileName,
        backup,
      });
    } catch {
      // تجاهل الملف التالف
    }
  }

  return backups.sort(
    (a, b) =>
      new Date(
        b.backup.createdAt
      ).getTime() -
      new Date(
        a.backup.createdAt
      ).getTime()
  );
}

/* ==============================
   حذف نسخة
============================== */

export async function deleteBackup(
  fileName: string
) {
  if (
    !fileName.endsWith('.json')
  ) {
    return false;
  }

  await Filesystem.deleteFile({
    path:
      `${BACKUP_FOLDER}/${fileName}`,

    directory:
      Directory.Data,
  });

  return true;
}

/* ==============================
   تحويل إلى JSON
============================== */

export function backupToJson(
  backup: BackupFile
) {
  return JSON.stringify(
    backup,
    null,
    2
  );
}

/* ==============================
   قراءة ملف مستورد
============================== */

export function parseBackupFile(
  text: string
): BackupFile {
  const backup =
    JSON.parse(text) as BackupFile;

  validateBackup(backup);

  return backup;
}

/* ==============================
   رابط الملف
============================== */

export async function getBackupFileUri(
  fileName: string
) {
  const result =
    await Filesystem.getUri({
      path:
        `${BACKUP_FOLDER}/${fileName}`,

      directory:
        Directory.Data,
    });

  return result.uri;
}

/* ==============================
   تصدير نسخة
============================== */

export async function saveBackupForExport(
  backup: BackupFile
) {
  validateBackup(backup);

  const fileName =
    `BAKR-PRO-BACKUP-` +
    `${dateTimeId()}.json`;

  await writeBackupFile(
    fileName,
    backup
  );

  return {
    fileName,

    uri:
      await getBackupFileUri(
        fileName
      ),
  };
    }
