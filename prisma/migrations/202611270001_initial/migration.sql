-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateTable
CREATE TABLE "District" (
    "name" TEXT NOT NULL,

    CONSTRAINT "District_pkey" PRIMARY KEY ("name")
);

-- CreateTable
CREATE TABLE "Block" (
    "name" TEXT NOT NULL,
    "districtName" TEXT NOT NULL,

    CONSTRAINT "Block_pkey" PRIMARY KEY ("name")
);

-- CreateTable
CREATE TABLE "School" (
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "blockName" TEXT NOT NULL,

    CONSTRAINT "School_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "MonthlyResponse" (
    "schoolCode" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "submittedAt" TIMESTAMP(3) NOT NULL,
    "conducted" BOOLEAN NOT NULL,
    "evidenceSubmitted" BOOLEAN NOT NULL,
    "classesLabel" TEXT NOT NULL,
    "subjectLabel" TEXT NOT NULL,
    "enr6" INTEGER NOT NULL,
    "s6" INTEGER NOT NULL,
    "m6" INTEGER NOT NULL,
    "enr7" INTEGER NOT NULL,
    "s7" INTEGER NOT NULL,
    "m7" INTEGER NOT NULL,
    "enr8" INTEGER NOT NULL,
    "s8" INTEGER NOT NULL,
    "m8" INTEGER NOT NULL,
    "totalEnrollment" INTEGER NOT NULL,
    "totalAttendance" INTEGER NOT NULL,
    "csvAttendanceRate" DOUBLE PRECISION NOT NULL,
    "csvRiskStatus" TEXT NOT NULL,

    CONSTRAINT "MonthlyResponse_pkey" PRIMARY KEY ("schoolCode","month")
);

-- CreateTable
CREATE TABLE "Grant" (
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "donor" TEXT NOT NULL,
    "periodStart" DATE NOT NULL,
    "periodEnd" DATE NOT NULL,

    CONSTRAINT "Grant_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "GrantDistrict" (
    "grantCode" TEXT NOT NULL,
    "districtName" TEXT NOT NULL,

    CONSTRAINT "GrantDistrict_pkey" PRIMARY KEY ("grantCode","districtName")
);

-- CreateTable
CREATE TABLE "FinanceLine" (
    "grantCode" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "budgetLine" TEXT NOT NULL,
    "approvedUnits" INTEGER NOT NULL,
    "monthlyUsed" INTEGER NOT NULL,
    "cumulativeUsed" INTEGER NOT NULL,
    "csvCumulativeRate" DOUBLE PRECISION NOT NULL,
    "note" TEXT NOT NULL,

    CONSTRAINT "FinanceLine_pkey" PRIMARY KEY ("grantCode","month","budgetLine")
);

-- CreateTable
CREATE TABLE "GrantMonthReport" (
    "grantCode" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "periodEnd" DATE NOT NULL,
    "dueDate" DATE NOT NULL,
    "reportStatus" TEXT NOT NULL,
    "milestoneSummaryRaw" TEXT NOT NULL,
    "providedDraftText" TEXT NOT NULL,
    "providedStats" JSONB NOT NULL,

    CONSTRAINT "GrantMonthReport_pkey" PRIMARY KEY ("grantCode","month")
);

-- CreateTable
CREATE TABLE "Milestone" (
    "grantCode" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "ownerRole" TEXT NOT NULL,

    CONSTRAINT "Milestone_pkey" PRIMARY KEY ("grantCode","month","name")
);

-- CreateTable
CREATE TABLE "MediaAsset" (
    "recordId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "grantCode" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "districtLabel" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "caption" TEXT NOT NULL,
    "relativePath" TEXT NOT NULL,
    "usageNote" TEXT NOT NULL,
    "isSynthetic" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "MediaAsset_pkey" PRIMARY KEY ("recordId")
);

-- CreateTable
CREATE TABLE "ImportRun" (
    "id" SERIAL NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "files" JSONB NOT NULL,
    "rowsRead" INTEGER NOT NULL,
    "rowsUpserted" INTEGER NOT NULL,

    CONSTRAINT "ImportRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DataQualityIssue" (
    "id" SERIAL NOT NULL,
    "runId" INTEGER NOT NULL,
    "code" TEXT NOT NULL,
    "severity" TEXT NOT NULL,
    "detail" JSONB NOT NULL,

    CONSTRAINT "DataQualityIssue_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ActionItem" (
    "id" SERIAL NOT NULL,
    "scopeType" TEXT NOT NULL,
    "scopeKey" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "ownerRole" TEXT NOT NULL,
    "priority" TEXT NOT NULL,
    "dueDate" DATE NOT NULL,
    "status" TEXT NOT NULL,
    "linkedMetric" TEXT NOT NULL,
    "linkedFactId" TEXT NOT NULL,
    "createdBy" TEXT NOT NULL,

    CONSTRAINT "ActionItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReportDraft" (
    "id" SERIAL NOT NULL,
    "grantCode" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "factSnapshot" JSONB NOT NULL,
    "text" TEXT NOT NULL,
    "validationResult" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReportDraft_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MonthlyResponse_month_idx" ON "MonthlyResponse"("month");

-- CreateIndex
CREATE INDEX "DataQualityIssue_runId_code_idx" ON "DataQualityIssue"("runId", "code");

-- AddForeignKey
ALTER TABLE "Block" ADD CONSTRAINT "Block_districtName_fkey" FOREIGN KEY ("districtName") REFERENCES "District"("name") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "School" ADD CONSTRAINT "School_blockName_fkey" FOREIGN KEY ("blockName") REFERENCES "Block"("name") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MonthlyResponse" ADD CONSTRAINT "MonthlyResponse_schoolCode_fkey" FOREIGN KEY ("schoolCode") REFERENCES "School"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GrantDistrict" ADD CONSTRAINT "GrantDistrict_grantCode_fkey" FOREIGN KEY ("grantCode") REFERENCES "Grant"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GrantDistrict" ADD CONSTRAINT "GrantDistrict_districtName_fkey" FOREIGN KEY ("districtName") REFERENCES "District"("name") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinanceLine" ADD CONSTRAINT "FinanceLine_grantCode_fkey" FOREIGN KEY ("grantCode") REFERENCES "Grant"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GrantMonthReport" ADD CONSTRAINT "GrantMonthReport_grantCode_fkey" FOREIGN KEY ("grantCode") REFERENCES "Grant"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Milestone" ADD CONSTRAINT "Milestone_grantCode_month_fkey" FOREIGN KEY ("grantCode", "month") REFERENCES "GrantMonthReport"("grantCode", "month") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MediaAsset" ADD CONSTRAINT "MediaAsset_grantCode_fkey" FOREIGN KEY ("grantCode") REFERENCES "Grant"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DataQualityIssue" ADD CONSTRAINT "DataQualityIssue_runId_fkey" FOREIGN KEY ("runId") REFERENCES "ImportRun"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

