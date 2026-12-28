-- Every group is for friends now: nobody finds it without its link, and its link lets them straight in.
UPDATE "groups" SET "visibility" = 'private', "admission" = 'automatic';
