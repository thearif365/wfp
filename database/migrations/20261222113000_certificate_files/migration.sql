-- A medical leave's certificate is an employee file of kind 'certificate', with no document type.
ALTER TABLE "employee_files" DROP CONSTRAINT "employee_files_kind_check";
ALTER TABLE "employee_files" ADD CONSTRAINT "employee_files_kind_check" CHECK ((("kind" = 'photo' OR "kind" = 'certificate') AND "type_id" IS NULL) OR ("kind" = 'document' AND "type_id" IS NOT NULL));
