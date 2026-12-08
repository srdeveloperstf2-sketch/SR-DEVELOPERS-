-- Read-only inventory of explicit PostgreSQL default-ACL overrides affecting API roles.
-- Includes global defaults and the public/Supabase API schemas. This does not mutate ACLs.
select
  case when d.defaclnamespace = 0 then '<GLOBAL>' else n.nspname end as acl_scope,
  creator.rolname as object_creator,
  d.defaclobjtype as object_type,
  coalesce(grantee.rolname, 'PUBLIC') as grantee,
  acl.privilege_type,
  acl.is_grantable,
  count(*) as acl_entry_count
from pg_default_acl d
left join pg_namespace n on n.oid = d.defaclnamespace
join pg_roles creator on creator.oid = d.defaclrole
cross join lateral aclexplode(d.defaclacl) acl
left join pg_roles grantee on grantee.oid = acl.grantee
where (d.defaclnamespace = 0 or n.nspname in ('public', 'storage', 'graphql', 'graphql_public'))
  and d.defaclobjtype in ('r', 'f', 'S', 'n', 'T')
  and (acl.grantee = 0 or grantee.rolname in ('anon', 'authenticated'))
group by 1, 2, 3, 4, 5, 6
order by acl_scope, object_creator, object_type, grantee, privilege_type;
